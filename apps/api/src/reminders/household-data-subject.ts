import { makeFakeClock } from "../clock/fake-clock";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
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

  return {
    owner: reminders.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const scheduled = await reminders.schedule(household, {
        key: "meeting-soon:2026-11-21",
        for: { kind: "household" },
        dueAt: new Date("2026-11-21T17:00:00.000Z"),
        notification: { title: "Kin", body: "Your meeting starts in an hour." },
      });
      if (!scheduled.ok) throw new Error(scheduled.error);
    },
    holdsDataFor: async (household) => (await remindersRepository.allFor(household.id)).length > 0,
  };
};
