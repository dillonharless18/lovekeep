import { QueueServiceClient, type QueueClient } from "@azure/storage-queue";
import { httpsStorageClient } from "../azure-storage/https-client";
import { Job } from "./job";
import type { WorkQueue } from "./ports";

export const WORK_QUEUE_NAME = "work";

export type StorageQueueWorkQueueConfig = {
  // Holds the storage account's key: never logged or repeated in an error.
  readonly connectionString: string;
  readonly queueName: string;
  readonly emulator?: true;
};

const queueFrom = (config: StorageQueueWorkQueueConfig): QueueClient =>
  httpsStorageClient({
    purpose: "work queue",
    connect: () => QueueServiceClient.fromConnectionString(config.connectionString).getQueueClient(config.queueName),
    emulator: config.emulator,
  });

// The Functions queue trigger reads message text as host.json's extensions.queues.messageEncoding, pinned to base64:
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
