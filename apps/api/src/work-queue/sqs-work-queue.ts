import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
  type SQSClientConfig,
} from "@aws-sdk/client-sqs";
import type { HeldMessage } from "./core";
import { Job } from "./job";
import type { WorkQueue, WorkQueueReader } from "./ports";

export type SqsWorkQueueConfig = Pick<SQSClientConfig, "credentials" | "requestHandler"> & {
  readonly region: string;
  readonly queueUrl: string;
  readonly timeoutMs?: number;
};

const LONGER_THAN_SQS_LONGEST_POLL_MS = 30_000;

const isHttps = (url: string) => URL.canParse(url) && new URL(url).protocol === "https:";

const nameOf = (error: unknown) => {
  if (!(error instanceof Error)) return "UnknownError";
  return "code" in error && typeof error.code === "string" ? error.code : error.name;
};

// SQS's own messages can name the queue and the caller, and with them the AWS account, so only the error's name is passed on.
const withoutIds = (error: unknown) => {
  const name = nameOf(error);
  return Object.assign(new Error(`Work queue failed: ${name}`), { name });
};

const connectionTo = ({ queueUrl, timeoutMs = LONGER_THAN_SQS_LONGEST_POLL_MS, ...connection }: SqsWorkQueueConfig) => {
  if (!isHttps(queueUrl)) throw new Error("The work queue's URL must be an https URL");
  // Otherwise the SDK follows the URL's host into another region, and first writes the URL, AWS account included, to the console.
  const client = new SQSClient({ ...connection, useQueueUrlAsEndpoint: false });
  const asking = async <Answer>(ask: (options: { readonly abortSignal: AbortSignal }) => Promise<Answer>): Promise<Answer> => {
    try {
      return await ask({ abortSignal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw withoutIds(error);
    }
  };
  return { client, QueueUrl: queueUrl, asking };
};

const messageIn = (body: string | undefined): unknown => {
  try {
    return JSON.parse(body ?? "");
  } catch {
    return body;
  }
};

export const makeSqsWorkQueue = (config: SqsWorkQueueConfig): WorkQueue => {
  const { client, QueueUrl, asking } = connectionTo(config);
  return {
    enqueue: async (job) => {
      const MessageBody = JSON.stringify(Job.parse(job));
      await asking((options) => client.send(new SendMessageCommand({ QueueUrl, MessageBody }), options));
    },
  };
};

export const makeSqsWorkQueueReader = (config: SqsWorkQueueConfig): WorkQueueReader => {
  const { client, QueueUrl, asking } = connectionTo(config);

  const hideFor = async ({ receipt: ReceiptHandle }: HeldMessage, VisibilityTimeout: number) => {
    await asking((options) =>
      client.send(new ChangeMessageVisibilityCommand({ QueueUrl, ReceiptHandle, VisibilityTimeout }), options),
    );
  };

  return {
    takeNext: async ({ leaseSeconds, waitSeconds }) => {
      const one = { QueueUrl, MaxNumberOfMessages: 1, VisibilityTimeout: leaseSeconds, WaitTimeSeconds: waitSeconds };
      const { Messages: [next] = [] } = await asking((options) => client.send(new ReceiveMessageCommand(one), options));
      if (!next) return undefined;
      if (!next.ReceiptHandle) throw new Error("SQS handed out a message without its receipt");
      return { message: messageIn(next.Body), receipt: next.ReceiptHandle };
    },
    finish: async ({ receipt: ReceiptHandle }) => {
      await asking((options) => client.send(new DeleteMessageCommand({ QueueUrl, ReceiptHandle }), options));
    },
    keepHolding: hideFor,
    letGo: (held) => hideFor(held, 0),
  };
};
