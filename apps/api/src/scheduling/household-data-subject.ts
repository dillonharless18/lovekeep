import { makeFakeClock } from "../clock/fake-clock";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { remindersOnFakes } from "../testing/reminders";
import { signedInMemberOf } from "../testing/signed-in-member";
import { makeFakeCalendarInviteSender } from "./fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "./fake-invite-send-ledger";
import type { MeetingSchedulesRepository } from "./ports";
import { makePreMeetingReminders } from "./pre-meeting-reminders";
import { makeScheduling } from "./shell";

export const meetingScheduleExportSection: ExportSectionContract = { empty: null };

export const meetingScheduleOwnerSubject = (repositories: {
  readonly meetingSchedulesRepository: MeetingSchedulesRepository;
  readonly householdsRepository: HouseholdsRepository;
}): HouseholdDataOwnerSubject => {
  const { meetingSchedulesRepository, householdsRepository } = repositories;
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00Z"));
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeFakeCalendarInviteSender(),
    inviteSendLedger: makeFakeInviteSendLedger(),
    preMeetingReminders: makePreMeetingReminders({
      householdsRepository,
      meetingSchedulesRepository,
      reminders: remindersOnFakes(clock).reminders,
      clock,
    }),
    clock,
  });

  return {
    owner: scheduling.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const saved = await scheduling.setScheduleFor(signedInMemberOf(household), {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
      });
      if (!saved.ok) throw new Error(saved.error);
    },
    holdsDataFor: async (household) =>
      (await meetingSchedulesRepository.find(household.id)) !== undefined,
  };
};
