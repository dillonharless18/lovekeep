import { QueueServiceClient } from "@azure/storage-queue";
import { inject } from "vitest";
import { freshStorageName } from "../testing/fresh-storage-name";
import { Job } from "./job";
import type { JobRunner } from "./ports";
import { makeStorageQueueWorkQueue } from "./storage-queue-work-queue";
import { describeWorkQueue } from "./work-queue.shared-suite";

const azuriteConnectionString = inject("azuriteConnectionString");

const MOST_MESSAGES_A_RECEIVE_RETURNS = 32;

const runQueuedAsTheTriggerDoes = async (queueName: string, runJob: JobRunner) => {
  const queue = QueueServiceClient.fromConnectionString(azuriteConnectionString).getQueueClient(queueName);
  if (!(await queue.exists())) return;
  for (;;) {
    const { receivedMessageItems } = await queue.receiveMessages({ numberOfMessages: MOST_MESSAGES_A_RECEIVE_RETURNS });
    if (receivedMessageItems.length === 0) return;
    for (const message of receivedMessageItems) {
      try {
        await runJob(Job.parse(JSON.parse(Buffer.from(message.messageText, "base64").toString("utf8"))));
        await queue.deleteMessage(message.messageId, message.popReceipt);
      } catch {
        continue;
      }
    }
  }
};

describeWorkQueue("Azure Storage Queue on Azurite, read as the Functions trigger reads it", async (runJob) => {
  const queueName = freshStorageName("work");
  return {
    queue: makeStorageQueueWorkQueue({ connectionString: azuriteConnectionString, queueName, emulator: true }),
    runQueued: () => runQueuedAsTheTriggerDoes(queueName, runJob),
  };
});
