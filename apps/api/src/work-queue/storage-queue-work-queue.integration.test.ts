import { QueueServiceClient } from "@azure/storage-queue";
import { AzuriteContainer, type StartedAzuriteContainer } from "@testcontainers/azurite";
import { afterAll, beforeAll } from "vitest";
import { Job } from "./job";
import { makeStorageQueueWorkQueue } from "./storage-queue-work-queue";
import { describeWorkQueue } from "./work-queue.shared-suite";

let azurite: StartedAzuriteContainer;
let queuesMade = 0;

beforeAll(async () => {
  azurite = await new AzuriteContainer("mcr.microsoft.com/azure-storage/azurite:3.35.0")
    .withInMemoryPersistence()
    .withSkipApiVersionCheck()
    .start();
});

afterAll(async () => {
  await azurite?.stop();
});

const MOST_MESSAGES_A_RECEIVE_RETURNS = 32;

const runQueuedJobs = async (queueName: string, ran: Job[]) => {
  const queue = QueueServiceClient.fromConnectionString(azurite.getConnectionString()).getQueueClient(queueName);
  if (!(await queue.exists())) return;
  for (;;) {
    const { receivedMessageItems } = await queue.receiveMessages({ numberOfMessages: MOST_MESSAGES_A_RECEIVE_RETURNS });
    if (receivedMessageItems.length === 0) return;
    for (const message of receivedMessageItems) {
      ran.push(Job.parse(JSON.parse(Buffer.from(message.messageText, "base64").toString("utf8"))));
      await queue.deleteMessage(message.messageId, message.popReceipt);
    }
  }
};

describeWorkQueue("Azure Storage Queue on Azurite, read as the Functions trigger reads it", async () => {
  queuesMade += 1;
  const queueName = `work${queuesMade}`;
  const ran: Job[] = [];
  return {
    queue: makeStorageQueueWorkQueue({ connectionString: azurite.getConnectionString(), queueName, emulator: true }),
    ranJobs: async () => {
      await runQueuedJobs(queueName, ran);
      return ran;
    },
  };
});
