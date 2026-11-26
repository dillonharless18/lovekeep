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
import type { HouseholdDataOwner, HouseholdsRepository, HouseholdTimeZoneFollower } from "../households/ports";
import type { Reminders } from "../reminders/shell";
import type { Identity } from "../sessions/core";
import {
  afterInvitesSent,
  cancellationAfterHouseholdGone,
  cancellationOnDeletion,
  invitesFor,
  reservationFor,
  toScheduleExport,
  type CalendarInviteCancellation,
  type InviteOutcome,
  type InvitePlan,
  type MeetingSchedule,
} from "./core";
import { PRE_MEETING_REMINDER_KEY, preMeetingReminderFor, withoutPreMeetingReminder } from "./pre-meeting-reminder";
import type { CalendarInviteSender, InviteSendLedger, MeetingSchedulesRepository } from "./ports";

export type SchedulingDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity" | "findById">;
  readonly meetingSchedulesRepository: MeetingSchedulesRepository;
  readonly calendarInviteSender: CalendarInviteSender;
  readonly inviteSendLedger: InviteSendLedger;
  readonly reminders: Pick<Reminders, "scheduleForHousehold" | "heldFor" | "cancel" | "householdsHolding">;
  readonly clock: Clock;
};

const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

const errorCodeOf = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : error instanceof Error
      ? error.name
      : "unknown";

export const makeScheduling = (deps: SchedulingDeps) => {
  const { householdsRepository, meetingSchedulesRepository, calendarInviteSender, inviteSendLedger, reminders, clock } =
    deps;

  const reserveThenSend = async (sender: Identity, plan: InvitePlan, now: Date): Promise<InviteOutcome> => {
    const { request, cancel } = plan;
    const reservation = reservationFor(plan, now);
    if (reservation && !(await inviteSendLedger.reserve(sender, reservation))) return { kind: "over-budget" };
    return {
      kind: "sent",
      ...(request ? { request: await calendarInviteSender.send(request) } : {}),
      ...(cancel ? { cancel: await calendarInviteSender.send(cancel) } : {}),
    };
  };

  const cancelWithinBudget = (sender: Identity, cancel: CalendarInviteCancellation) =>
    reserveThenSend(sender, { sequence: cancel.sequence, cancel }, cancel.sentAt);

  const remindBeforeNextMeeting = async (
    household: Household,
    recurrence: MeetingRecurrence,
    now: Date,
  ): Promise<Result<void, "household-gone">> => {
    const held = await reminders.heldFor(household, PRE_MEETING_REMINDER_KEY);
    const plan = preMeetingReminderFor({ household, recurrence, ...(held ? { held } : {}), now });
    if (plan.kind === "schedule") return reminders.scheduleForHousehold(household, plan.request);
    if (plan.kind === "cancel") await reminders.cancel(household, PRE_MEETING_REMINDER_KEY);
    return ok(undefined);
  };

  const keep = async (
    sender: Identity,
    household: Household,
    existing: MeetingSchedule | undefined,
    recurrence: MeetingRecurrence,
  ): Promise<Result<MeetingScheduleSaved, "household-not-set-up">> => {
    const now = clock.now();
    const plan = invitesFor({ household, existing, recurrence, now });
    const outcome = await reserveThenSend(sender, plan, now);
    const { schedule, delivery } = afterInvitesSent({ household, existing, recurrence, plan, outcome });
    const saved = await meetingSchedulesRepository.save(schedule);
    const reminded = saved.ok ? await remindBeforeNextMeeting(household, recurrence, clock.now()) : saved;
    if (reminded.ok) {
      return ok({ schedule: toMeetingScheduleView(recurrence, household.timeZone, now), invites: delivery });
    }

    const cancel = cancellationAfterHouseholdGone(plan, outcome, clock.now());
    if (cancel) await cancelWithinBudget(sender, cancel);
    return err("household-not-set-up");
  };

  return {
    getScheduleFor: async (
      identity: Identity,
    ): Promise<Result<MeetingScheduleView, MeetingScheduleErrors["get"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const schedule = await meetingSchedulesRepository.find(household.id);
      if (!schedule) return err("no-meeting-schedule");
      return ok(toMeetingScheduleView(schedule.recurrence, household.timeZone, clock.now()));
    },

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
        timeZone: household.timeZone,
        now: clock.now(),
      });
      if (!recurrence.ok) return recurrence;
      return keep(identity, household, existing, recurrence.value);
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
      const changed = changeOccurrence(existing.recurrence, household.timeZone, occurrence, change, clock.now());
      if (!changed.ok) return changed;
      return keep(identity, household, existing, changed.value);
    },

    remindBeforeNextMeetings: async () => {
      const holdingOne = await reminders.householdsHolding(PRE_MEETING_REMINDER_KEY);
      const toRemind = withoutPreMeetingReminder(await meetingSchedulesRepository.recurrences(), holdingOne);
      for (const { householdId } of toRemind) {
        try {
          const household = await householdsRepository.findById(householdId);
          if (!household) {
            console.log(`Pre-meeting reminder not scheduled: household ${householdId} not found or not set up`);
            continue;
          }
          const schedule = await meetingSchedulesRepository.find(householdId);
          if (!schedule) continue;
          const reminded = await remindBeforeNextMeeting(household, schedule.recurrence, clock.now());
          if (!reminded.ok) console.log(`Pre-meeting reminder not scheduled: household ${householdId} is gone`);
        } catch (error) {
          console.error(`Pre-meeting reminder not scheduled: household ${householdId}, ${nameOf(error)}`);
        }
      }
    },

    timeZoneFollower: {
      module: "meetingSchedule",
      followTimeZone: async (household, changedBy) => {
        const existing = await meetingSchedulesRepository.find(household.id);
        if (!existing) return;
        await keep(changedBy, household, existing, existing.recurrence);
      },
    } satisfies HouseholdTimeZoneFollower,

    householdData: {
      module: "meetingSchedule",
      deleteHouseholdData: async (household) => {
        const deleted = await meetingSchedulesRepository.deleteFor(household.id);
        const decided = deleted && cancellationOnDeletion(deleted, household, clock.now());
        if (!decided) return;
        // Not awaited: deletion never waits on or fails because of an email.
        void cancelWithinBudget(decided.sender, decided.cancel).catch((error: unknown) => {
          console.error(`Calendar invite cancel not sent: ${errorCodeOf(error)}`);
        });
      },
      exportHouseholdData: async (household) => {
        const schedule = await meetingSchedulesRepository.find(household.id);
        return schedule ? toScheduleExport(schedule) : null;
      },
    } satisfies HouseholdDataOwner,
  };
};

export type Scheduling = ReturnType<typeof makeScheduling>;
