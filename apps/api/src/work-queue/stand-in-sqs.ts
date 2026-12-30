import type { SQSClientConfig } from "@aws-sdk/client-sqs";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { Clock, Pause } from "../clock/ports";

type SqsRequest = {
  readonly protocol: string;
  readonly hostname: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
};
type Asked = {
  readonly QueueUrl: string;
  readonly MessageBody: string;
  readonly ReceiptHandle: string;
  readonly VisibilityTimeout: number;
  readonly WaitTimeSeconds?: number;
  readonly MaxNumberOfMessages?: number;
};
type Answer = { readonly status: number; readonly body?: object };
type Message = { readonly body: string; readonly receives: number; readonly receipt?: string; readonly hiddenUntil: number };

const A_SECOND = 1_000;

export const sqsError = (name: string, message = name): Answer => ({
  status: 400,
  body: { __type: `com.amazonaws.sqs#${name}`, message },
});

const md5Of = (text: string) => createHash("md5").update(text).digest("hex");

export const makeStandInSqs = (
  { now, pause }: Clock & { readonly pause: Pause },
  { queueUrl, maxReceiveCount }: { readonly queueUrl: string; readonly maxReceiveCount: number },
  answerInstead: () => Answer | "never" | undefined = () => undefined,
) => {
  const messages = new Map<string, Message>();
  const deadLetters: string[] = [];
  let sent = 0;

  const nowMs = () => now().getTime();
  const heldUnder = (receipt: string) =>
    [...messages].find(([, message]) => message.receipt === receipt && message.hiddenUntil > nowMs());

  const send = ({ MessageBody }: Asked): Answer => {
    sent += 1;
    messages.set(`message-${sent}`, { body: MessageBody, receives: 0, hiddenUntil: nowMs() });
    return { status: 200, body: { MessageId: `message-${sent}`, MD5OfMessageBody: md5Of(MessageBody) } };
  };

  const receivable = ({ VisibilityTimeout, MaxNumberOfMessages = 1 }: Asked) => {
    const received = [];
    for (const [MessageId, message] of messages) {
      if (message.hiddenUntil > nowMs() || received.length === MaxNumberOfMessages) continue;
      if (message.receives >= maxReceiveCount) {
        deadLetters.push(message.body);
        messages.delete(MessageId);
        continue;
      }
      const receives = message.receives + 1;
      const receipt = `${MessageId}-receipt-${receives}`;
      messages.set(MessageId, { ...message, receives, receipt, hiddenUntil: nowMs() + VisibilityTimeout * A_SECOND });
      received.push({ MessageId, ReceiptHandle: receipt, Body: message.body, MD5OfBody: md5Of(message.body) });
    }
    return received;
  };

  const receive = async (asked: Asked): Promise<Answer> => {
    const waitEnds = nowMs() + (asked.WaitTimeSeconds ?? 0) * A_SECOND;
    for (;;) {
      const received = receivable(asked);
      if (received.length > 0) return { status: 200, body: { Messages: received } };
      if (nowMs() >= waitEnds) return { status: 200, body: {} };
      await pause(Math.min(A_SECOND, waitEnds - nowMs()));
    }
  };

  const remove = ({ ReceiptHandle }: Asked): Answer => {
    for (const [id, { receipt }] of messages) if (receipt === ReceiptHandle) messages.delete(id);
    return { status: 200 };
  };

  const changeVisibility = ({ ReceiptHandle, VisibilityTimeout }: Asked): Answer => {
    const held = heldUnder(ReceiptHandle);
    if (!held) return sqsError("MessageNotInflight");
    const [id, message] = held;
    messages.set(id, { ...message, hiddenUntil: nowMs() + VisibilityTimeout * A_SECOND });
    return { status: 200 };
  };

  const actions: Readonly<Record<string, (asked: Asked) => Answer | Promise<Answer>>> = {
    "AmazonSQS.SendMessage": send,
    "AmazonSQS.ReceiveMessage": receive,
    "AmazonSQS.DeleteMessage": remove,
    "AmazonSQS.ChangeMessageVisibility": changeVisibility,
  };

  const answer = async ({ protocol, hostname, headers, body }: SqsRequest): Promise<Answer> => {
    const asked: Asked = JSON.parse(new TextDecoder().decode(body));
    if (asked.QueueUrl !== queueUrl || `${protocol}//${hostname}` !== new URL(queueUrl).origin) return sqsError("QueueDoesNotExist");
    return actions[headers["x-amz-target"] ?? ""]?.(asked) ?? sqsError("UnsupportedOperation");
  };

  const requestHandler: SQSClientConfig["requestHandler"] = {
    handle: async (request: SqsRequest, { abortSignal }: { readonly abortSignal?: AbortSignal } = {}) => {
      const answered = answerInstead() ?? (await answer(request));
      if (answered === "never") {
        return new Promise((_, reject) => {
          abortSignal?.addEventListener("abort", () => reject(Object.assign(new Error("Request aborted"), { name: "AbortError" })));
        });
      }
      const { status, body } = answered;
      if (status >= 400) await pause(A_SECOND);
      const headers = { "content-type": "application/x-amz-json-1.0" };
      return { response: { statusCode: status, headers, body: Readable.from([Buffer.from(body ? JSON.stringify(body) : "")]) } };
    },
  };

  return {
    requestHandler,
    put: (body: string) => send({ QueueUrl: queueUrl, MessageBody: body, ReceiptHandle: "", VisibilityTimeout: 0 }),
    bodies: () => [...messages.values()].map(({ body }) => body),
    deadLetters: (): readonly string[] => deadLetters,
  };
};
