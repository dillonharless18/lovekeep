import type { Clock } from "../clock/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";

export const remindersOnFakes = (
  clock: Clock,
  remindersRepository = makeFakeRemindersRepository(),
  pushNotifier = makeFakePushNotifier({ clock }),
) => ({
  reminders: makeReminders({ remindersRepository, pushNotifier, idGenerator: makeFakeIdGenerator(), clock }),
  remindersRepository,
  pushNotifier,
});
