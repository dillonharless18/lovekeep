import { SQSClient, type SQSClientConfig } from "@aws-sdk/client-sqs";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { Clock } from "../clock/ports";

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
  clock: Pick<Clock, "now">,
  { queueUrl, maxReceiveCount }: { readonly queueUrl: string; readonly maxReceiveCount: number },
  answerInstead: () => Answer | "never" | undefined = () => undefined,
) => {
  const messages = new Map<string, Message>();
  const deadLetters: string[] = [];
  let sent = 0;

  const nowMs = () => clock.now().getTime();
  const heldUnder = (receipt: string) =>
    [...messages].find(([, message]) => message.receipt === receipt && message.hiddenUntil > nowMs());

  const send = ({ MessageBody }: Asked): Answer => {
    sent += 1;
    messages.set(`message-${sent}`, { body: MessageBody, receives: 0, hiddenUntil: nowMs() });
    return { status: 200, body: { MessageId: `message-${sent}`, MD5OfMessageBody: md5Of(MessageBody) } };
  };

  const receive = ({ VisibilityTimeout, MaxNumberOfMessages = 1 }: Asked): Answer => {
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
    return { status: 200, body: received.length === 0 ? {} : { Messages: received } };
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

  const actions: Readonly<Record<string, (asked: Asked) => Answer>> = {
    "AmazonSQS.SendMessage": send,
    "AmazonSQS.ReceiveMessage": receive,
    "AmazonSQS.DeleteMessage": remove,
    "AmazonSQS.ChangeMessageVisibility": changeVisibility,
  };

  const answer = ({ protocol, hostname, headers, body }: SqsRequest): Answer => {
    const asked: Asked = JSON.parse(Buffer.from(body).toString("utf8"));
    if (asked.QueueUrl !== queueUrl || `${protocol}//${hostname}` !== new URL(queueUrl).origin) return sqsError("QueueDoesNotExist");
    return actions[headers["x-amz-target"] ?? ""]?.(asked) ?? sqsError("UnsupportedOperation");
  };

  const requestHandler: SQSClientConfig["requestHandler"] = {
    handle: async (request: SqsRequest, { abortSignal }: { readonly abortSignal?: AbortSignal } = {}) => {
      const answered = answerInstead() ?? answer(request);
      if (answered === "never") {
        return new Promise((_, reject) => {
          abortSignal?.addEventListener("abort", () => reject(Object.assign(new Error("Request aborted"), { name: "AbortError" })));
        });
      }
      const { status, body } = answered;
      const headers = { "content-type": "application/x-amz-json-1.0" };
      return { response: { statusCode: status, headers, body: Readable.from([Buffer.from(body ? JSON.stringify(body) : "")]) } };
    },
  };

  return {
    client: new SQSClient({
      region: "us-east-1",
      credentials: { accessKeyId: "test-key", secretAccessKey: "test-secret" },
      requestHandler,
    }),
    put: (body: string) => send({ QueueUrl: queueUrl, MessageBody: body, ReceiptHandle: "", VisibilityTimeout: 0 }),
    bodies: () => [...messages.values()].map(({ body }) => body),
    deadLetters: (): readonly string[] => deadLetters,
  };
};
