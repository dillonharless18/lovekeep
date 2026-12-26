import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { ReminderRecipients } from "./core";
import { makeFakePushNotifier } from "./fake-push-notifier";
import type { RemindersRepository } from "./ports";
import { makeReminders } from "./shell";

export const remindersExportSection: ExportSectionContract = { empty: [] };

export const remindersOwnerSubject = (repositories: {
  readonly remindersRepository: RemindersRepository;
  readonly householdsRepository: HouseholdsRepository;
}): HouseholdDataOwnerSubject => {
  const { remindersRepository, householdsRepository } = repositories;
  const reminders = makeReminders({
    remindersRepository,
    pushNotifier: makeFakePushNotifier(),
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-21T12:00:00.000Z")),
  });

  const schedule = async (household: Household, recipients: ReminderRecipients, body: string) => {
    const scheduled = await reminders.schedule(household, {
      key: `reminder:${body}`,
      for: recipients,
      dueAt: new Date("2026-11-21T17:00:00.000Z"),
      notification: { title: "Lovekeep", body },
    });
    if (!scheduled.ok) throw new Error(scheduled.error);
  };

  return {
    owner: reminders.householdData,
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      await schedule(household, { kind: "household" }, "Your meeting starts in an hour.");
    },
    privateEntries: "kept",
    keepPrivateDataFor: async (household, author) => {
      await schedule(household, { kind: "member", memberId: author.id }, "Your partner's birthday is in two weeks.");
    },
    holdsDataFor: async (household) => (await remindersRepository.allFor(household.id)).length > 0,
  };
};
