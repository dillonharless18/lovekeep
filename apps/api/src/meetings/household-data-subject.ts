import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { MeetingsRepository } from "./ports";
import { makeMeetings } from "./shell";

// A Household that never held a Meeting exports an empty list.
export const meetingsExportSection: ExportSectionContract = { empty: [] };

// Meetings' part in deleting and exporting a Household, over whichever
// repository the test gives it: a linked Member starts a Meeting.
export const meetingsOwnerSubject = (meetingsRepository: MeetingsRepository): HouseholdDataOwnerSubject => {
  const householdsRepository = makeFakeHouseholdsRepository();
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-20T17:00:00Z")),
  });

  return {
    owner: meetings.householdData,
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const identity = household.members.find((member) => member.identity)?.identity;
      if (!identity) throw new Error("The Household needs a linked Member to start a Meeting");
      const started = await meetings.startUnscheduledMeetingFor(identity);
      if (!started.ok) throw new Error(started.error);
    },
    holdsDataFor: async (household) => (await meetingsRepository.allFor(household.id)).length > 0,
  };
};
