import { app } from "@azure/functions";
import { composeAudioSweepFunction } from "../composition/audio-sweep-function";
import {
  assertFunctionsEnvironment,
  readAudioSweepFunctionConfig,
  readRemindersFunctionConfig,
  readWorkFunctionConfig,
  STORAGE_CONNECTION_SETTING,
} from "../composition/config";
import { composeRemindersFunction } from "../composition/reminders-function";
import { composeWorkFunction } from "../composition/work-function";
import { WORK_QUEUE_NAME } from "../work-queue/storage-queue-work-queue";

const EVERY_MINUTE = "0 * * * * *";
const DAILY_AT_HALF_PAST_THREE_UTC = "0 30 3 * * *";

assertFunctionsEnvironment(process.env);

let dispatch: ReturnType<typeof composeRemindersFunction> | undefined;
const remindersDispatch = () => (dispatch ??= composeRemindersFunction(readRemindersFunctionConfig(process.env)));

let audioSweep: ReturnType<typeof composeAudioSweepFunction> | undefined;
const audioSweepFunction = () => (audioSweep ??= composeAudioSweepFunction(readAudioSweepFunctionConfig(process.env)));

let work: ReturnType<typeof composeWorkFunction> | undefined;
const workFunction = () => (work ??= composeWorkFunction(readWorkFunctionConfig(process.env)));

app.hook.appTerminate(async () => {
  await dispatch?.terminate();
  await audioSweep?.close();
  await work?.close();
});

app.timer("reminders", {
  schedule: EVERY_MINUTE,
  handler: () => remindersDispatch().run(),
});

app.timer("audio-sweep", {
  schedule: DAILY_AT_HALF_PAST_THREE_UTC,
  handler: () => audioSweepFunction().run(),
});

app.storageQueue("work", {
  queueName: WORK_QUEUE_NAME,
  connection: STORAGE_CONNECTION_SETTING,
  handler: (message: unknown) => workFunction().handle(message),
});
