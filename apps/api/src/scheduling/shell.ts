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
  afterInvitesSent,
  cancellationOnDeletion,
  invitesFor,
  toScheduleExport,
  type ScheduleInvites,
  type MeetingSchedule,
  type SendResults,
} from "./core";
import type { CalendarInviteSender, MeetingSchedulesRepository } from "./ports";

export type SchedulingDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly meetingSchedulesRepository: MeetingSchedulesRepository;
  readonly calendarInviteSender: CalendarInviteSender;
  readonly clock: Clock;
};

export const makeScheduling = (deps: SchedulingDeps) => {
  const { householdsRepository, meetingSchedulesRepository, calendarInviteSender, clock } = deps;

  const sendEach = async ({ request, cancel }: ScheduleInvites): Promise<SendResults> => ({
    ...(request ? { request: await calendarInviteSender.send(request) } : {}),
    ...(cancel ? { cancel: await calendarInviteSender.send(cancel) } : {}),
  });

  const keep = async (
    household: Household,
    existing: MeetingSchedule | undefined,
    recurrence: MeetingRecurrence,
  ): Promise<MeetingScheduleSaved> => {
    const now = clock.now();
    const plan = invitesFor({ household, existing, recurrence, now });
    const sent = plan.kind === "send" ? await sendEach(plan.invites) : {};
    const { schedule, delivery } = afterInvitesSent({ household, existing, recurrence, plan, sent, now });
    await meetingSchedulesRepository.save(schedule);
    return { schedule: toMeetingScheduleView(recurrence, now), invites: delivery };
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

    setScheduleFor: async (
      identity: Identity,
      setting: MeetingScheduleSetting,
    ): Promise<Result<MeetingScheduleSaved, MeetingScheduleErrors["set"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const existing = await meetingSchedulesRepository.find(household.id);
      const recurrence = setRecurrence({ existing: existing?.recurrence, setting, now: clock.now() });
      if (!recurrence.ok) return recurrence;
      return ok(await keep(household, existing, recurrence.value));
    },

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

    householdData: {
      module: "meetingSchedule",
      deleteHouseholdData: async (household) => {
        const deleted = await meetingSchedulesRepository.deleteFor(household.id);
        const cancel = deleted && cancellationOnDeletion(deleted, household, clock.now());
        // Deleting a Household must never wait on, or fail because of, an
        // email: the cancel is a courtesy to the calendars holding the invite.
        if (cancel) void calendarInviteSender.send(cancel).catch(() => undefined);
      },
      exportHouseholdData: async (household) => {
        const schedule = await meetingSchedulesRepository.find(household.id);
        return schedule ? toScheduleExport(schedule) : null;
      },
    } satisfies HouseholdDataOwner,
  };
};

export type Scheduling = ReturnType<typeof makeScheduling>;
