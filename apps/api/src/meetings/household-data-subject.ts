import { makeFakeClock } from "../clock/fake-clock";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { signedInMemberOf } from "../testing/signed-in-member";
import type { MeetingsRepository } from "./ports";
import { makeMeetings } from "./shell";

export const meetingsExportSection: ExportSectionContract = { empty: [] };

export const meetingsOwnerSubject = (repositories: {
  readonly meetingsRepository: MeetingsRepository;
  readonly householdsRepository: HouseholdsRepository;
}): HouseholdDataOwnerSubject => {
  const { meetingsRepository, householdsRepository } = repositories;
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-20T17:00:00Z")),
  });

  return {
    owner: meetings.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const signedIn = signedInMemberOf(household);
      const started = await meetings.startUnscheduledMeetingFor(signedIn);
      if (!started.ok) throw new Error(started.error);
      const consented = await meetings.recordConsentFor(signedIn, started.value.meeting.id);
      if (!consented.ok) throw new Error(consented.error);
    },
    holdsDataFor: async (household) => (await meetingsRepository.allFor(household.id)).length > 0,
  };
};
