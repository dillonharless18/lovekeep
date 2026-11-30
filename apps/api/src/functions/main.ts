import { app } from "@azure/functions";
import { STORAGE_CONNECTION_SETTING } from "../composition/config";
import { handleQueuedWork } from "../work-queue/handle-queued-work";
import { logJob } from "../work-queue/log-job";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: STORAGE_CONNECTION_SETTING,
  handler: handleQueuedWork(logJob),
});
