import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam } from "../testing/households";
import { makeFakePushNotifier } from "./fake-push-notifier";
import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { makeReminders } from "./shell";

export const meetingSoon = { title: "Lovekeep", body: "Your meeting starts in an hour." };
export const dueAt = new Date("2026-11-21T17:00:00.000Z");
export const BOTH_MEMBERS_REMINDED = "Reminders dispatched: expired 0, sent 2, no-devices 0, not-sent 0, given up 0";

export const remindersWithOneDue = async (clockAt: Date) => {
  const clock = makeFakeClock(clockAt);
  const pushNotifier = makeFakePushNotifier({ clock });
  const remindersRepository = makeFakeRemindersRepository();
  const reminders = makeReminders({ remindersRepository, pushNotifier, idGenerator: makeFakeIdGenerator(), clock });
  await reminders.schedule(alexAndSam, { key: "meeting-soon", for: { kind: "household" }, dueAt, notification: meetingSoon });
  return { reminders, clock, pushNotifier, remindersRepository };
};
