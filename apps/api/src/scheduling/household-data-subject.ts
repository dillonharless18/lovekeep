import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeCalendarInviteSender } from "./fake-calendar-invite-sender";
import type { MeetingSchedulesRepository } from "./ports";
import { makeScheduling } from "./shell";

// A Household that never set a schedule exports none.
export const meetingScheduleExportSection: ExportSectionContract = { empty: null };

const signedInMemberOf = (household: Household) => {
  const identity = household.members.find((member) => member.identity)?.identity;
  if (!identity) throw new Error("The Household needs a linked Member to set its schedule");
  return identity;
};

// The Meeting Schedule's part in deleting and exporting a Household, over
// whichever repository the test gives it: a linked Member sets the schedule,
// as they would in the app.
export const meetingScheduleOwnerSubject = (
  meetingSchedulesRepository: MeetingSchedulesRepository,
): HouseholdDataOwnerSubject => {
  const householdsRepository = makeFakeHouseholdsRepository();
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeFakeCalendarInviteSender(),
    clock: makeFakeClock(new Date("2026-11-20T17:00:00Z")),
  });

  return {
    owner: scheduling.householdData,
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const saved = await scheduling.setScheduleFor(signedInMemberOf(household), {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
        timeZone: "America/New_York",
      });
      if (!saved.ok) throw new Error(saved.error);
    },
    holdsDataFor: async (household) =>
      (await meetingSchedulesRepository.find(household.id)) !== undefined,
  };
};
