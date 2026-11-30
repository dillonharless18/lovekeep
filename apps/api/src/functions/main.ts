import { app } from "@azure/functions";
import { readConfig, STORAGE_CONNECTION_SETTING } from "../composition/config";
import { composeWithPostgres } from "../composition/postgres";
import { reminderDispatchOf } from "../composition/reminder-dispatch";
import { makeDispatchFunction } from "../reminders/dispatch-function";
import { handleQueuedWork } from "../work-queue/handle-queued-work";
import { logJob } from "../work-queue/log-job";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

const EVERY_MINUTE = "0 * * * * *";

const config = readConfig(process.env);
if (config.adapters !== "postgres") throw new Error("The Functions run only on the Postgres adapters: set KIN_ADAPTERS=postgres");
const composition = await composeWithPostgres(config);
const dispatch = makeDispatchFunction(composition.reminders, reminderDispatchOf(composition));

app.hook.appTerminate(dispatch.terminate);

app.timer("reminders", {
  schedule: EVERY_MINUTE,
  handler: dispatch.run,
});

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: STORAGE_CONNECTION_SETTING,
  handler: handleQueuedWork(logJob),
});
