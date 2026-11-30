import { app } from "@azure/functions";
import { handleQueuedWork } from "../work-queue/handle-queued-work";
import { logJob } from "../work-queue/log-job";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: "AZURE_STORAGE_CONNECTION_STRING",
  handler: handleQueuedWork(logJob),
});
