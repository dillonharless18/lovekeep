import { QueueServiceClient, type QueueClient } from "@azure/storage-queue";
import { Job } from "./job";
import type { WorkQueue } from "./ports";

export type StorageQueueWorkQueueConfig = {
  // Holds the storage account's key: never logged or repeated in an error.
  readonly connectionString: string;
  readonly queueName: string;
  readonly emulator?: true;
};

const queueFrom = (config: StorageQueueWorkQueueConfig): QueueClient => {
  const unusable = new Error(
    "The work queue connection string doesn't give an https account-key client (the value isn't shown: it holds a secret)",
  );
  let queue: QueueClient;
  try {
    queue = QueueServiceClient.fromConnectionString(config.connectionString).getQueueClient(config.queueName);
  } catch {
    throw unusable;
  }
  if (!config.emulator && new URL(queue.url).protocol !== "https:") throw unusable;
  return queue;
};

// The Functions queue trigger decodes base64 message text unless host.json sets another messageEncoding:
// https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-storage-queue#host-json
const messageTextOf = (job: Job) => Buffer.from(JSON.stringify(Job.parse(job)), "utf8").toString("base64");

export const makeStorageQueueWorkQueue = (config: StorageQueueWorkQueueConfig): WorkQueue => {
  const queue = queueFrom(config);
  let created: Promise<unknown> | undefined;
  const createdQueue = () => {
    created ??= queue.createIfNotExists().catch((error: unknown) => {
      created = undefined;
      throw error;
    });
    return created;
  };

  return {
    enqueue: async (job) => {
      await createdQueue();
      await queue.sendMessage(messageTextOf(job));
    },
  };
};
