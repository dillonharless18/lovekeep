import {
  changeOccurrence,
  err,
  ok,
  setRecurrence,
  toMeetingScheduleView,
  type LocalDate,
  type MeetingRecurrence,
  type MeetingScheduleErrors,
  type MeetingScheduleSaved,
  type MeetingScheduleSetting,
  type MeetingScheduleView,
  type OccurrenceChange,
  type Result,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { Identity } from "../sessions/core";
import {
  afterRecurrenceChanged,
  cancellationOnDeletion,
  deliveryOf,
  toScheduleExport,
  type MeetingSchedule,
} from "./core";
import type { CalendarInviteSender, MeetingSchedulesRepository } from "./ports";

export type SchedulingDeps = {
  // Finds the signed-in person's Household.
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly meetingSchedulesRepository: MeetingSchedulesRepository;
  readonly calendarInviteSender: CalendarInviteSender;
  readonly clock: Clock;
};

// The Household's Meeting Schedule. Every operation works on the signed-in
// person's own Household, and every change updates the calendar invite.
export const makeScheduling = (deps: SchedulingDeps) => {
  const { householdsRepository, meetingSchedulesRepository, calendarInviteSender, clock } = deps;

  // Keeps the changed recurrence, then sends the invites it calls for.
  const keep = async (
    household: Household,
    existing: MeetingSchedule | undefined,
    recurrence: MeetingRecurrence,
  ): Promise<MeetingScheduleSaved> => {
    const now = clock.now();
    const { schedule, invites } = afterRecurrenceChanged({ household, existing, recurrence, now });
    await meetingSchedulesRepository.save(schedule);
    const results = [];
    for (const invite of invites) results.push(await calendarInviteSender.send(invite));
    return {
      schedule: toMeetingScheduleView(recurrence, now),
      invites: deliveryOf(invites, results),
    };
  };

  return {
    getScheduleFor: async (
      identity: Identity,
    ): Promise<Result<MeetingScheduleView, MeetingScheduleErrors["get"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const schedule = await meetingSchedulesRepository.find(household.id);
      if (!schedule) return err("no-meeting-schedule");
      return ok(toMeetingScheduleView(schedule.recurrence, clock.now()));
    },

    // Sets the schedule, or replaces its recurrence.
    setScheduleFor: async (
      identity: Identity,
      setting: MeetingScheduleSetting,
    ): Promise<Result<MeetingScheduleSaved, MeetingScheduleErrors["set"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const existing = await meetingSchedulesRepository.find(household.id);
      const recurrence = setRecurrence({
        existing: existing?.recurrence,
        setting,
        now: clock.now(),
      });
      return ok(await keep(household, existing, recurrence));
    },

    // Skips or moves one Meeting, or puts it back, without changing the
    // recurrence.
    changeOccurrenceFor: async (
      identity: Identity,
      occurrence: LocalDate,
      change: OccurrenceChange,
    ): Promise<Result<MeetingScheduleSaved, MeetingScheduleErrors["changeOccurrence"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const existing = await meetingSchedulesRepository.find(household.id);
      if (!existing) return err("no-meeting-schedule");
      const changed = changeOccurrence(existing.recurrence, occurrence, change, clock.now());
      if (!changed.ok) return changed;
      return ok(await keep(household, existing, changed.value));
    },

    // Deleting the Household deletes its schedule, then takes the Meetings
    // off the calendars holding the invite. The cancel is a courtesy: if it
    // can't go out, the deletion still stands.
    householdData: {
      module: "meetingSchedule",
      deleteHouseholdData: async (household) => {
        const schedule = await meetingSchedulesRepository.find(household.id);
        if (!schedule) return;
        await meetingSchedulesRepository.deleteFor(household.id);
        const cancel = cancellationOnDeletion(schedule, household, clock.now());
        if (cancel) await calendarInviteSender.send(cancel);
      },
      exportHouseholdData: async (household) => {
        const schedule = await meetingSchedulesRepository.find(household.id);
        return schedule ? toScheduleExport(schedule) : null;
      },
    } satisfies HouseholdDataOwner,
  };
};

export type Scheduling = ReturnType<typeof makeScheduling>;
