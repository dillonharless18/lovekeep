import { app } from "@azure/functions";
import { composeAudioSweepFunction } from "../composition/audio-sweep-function";
import {
  assertFunctionsEnvironment,
  readRemindersFunctionConfig,
  readStoredAudioFunctionConfig,
  STORAGE_CONNECTION_SETTING,
} from "../composition/config";
import { madeOnFirstUse } from "../composition/made-on-first-use";
import { composeRemindersFunction } from "../composition/reminders-function";
import { composeWorkFunction } from "../composition/work-function";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

const EVERY_MINUTE = "0 * * * * *";
const DAILY_AT_HALF_PAST_THREE_UTC = "0 30 3 * * *";

assertFunctionsEnvironment(process.env);

const reminders = madeOnFirstUse(() => composeRemindersFunction(readRemindersFunctionConfig(process.env)));
const audioSweep = madeOnFirstUse(() => composeAudioSweepFunction(readStoredAudioFunctionConfig(process.env)));
const work = madeOnFirstUse(() => composeWorkFunction(readStoredAudioFunctionConfig(process.env)));

app.hook.appTerminate(async () => {
  await reminders.ifMade((dispatch) => dispatch.terminate());
  await audioSweep.ifMade((sweep) => sweep.close());
  await work.ifMade((queued) => queued.close());
});

app.timer("reminders", {
  schedule: EVERY_MINUTE,
  handler: () => reminders.get().run(),
});

app.timer("audio-sweep", {
  schedule: DAILY_AT_HALF_PAST_THREE_UTC,
  handler: () => audioSweep.get().run(),
});

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: STORAGE_CONNECTION_SETTING,
  handler: (message: unknown) => work.get().handle(message),
});
