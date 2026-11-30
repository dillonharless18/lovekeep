import { app } from "@azure/functions";
import { assertFunctionsEnvironment, readRemindersFunctionConfig, STORAGE_CONNECTION_SETTING } from "../composition/config";
import { composeRemindersFunction } from "../composition/reminders-function";
import { handleQueuedWork } from "../work-queue/handle-queued-work";
import { logJob } from "../work-queue/log-job";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

const EVERY_MINUTE = "0 * * * * *";

assertFunctionsEnvironment(process.env);

let dispatch: ReturnType<typeof composeRemindersFunction> | undefined;
const remindersDispatch = () => (dispatch ??= composeRemindersFunction(readRemindersFunctionConfig(process.env)));

app.hook.appTerminate(async () => {
  await dispatch?.terminate();
});

app.timer("reminders", {
  schedule: EVERY_MINUTE,
  handler: () => remindersDispatch().run(),
});

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: STORAGE_CONNECTION_SETTING,
  handler: handleQueuedWork(logJob),
});
