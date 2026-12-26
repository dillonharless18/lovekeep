import { ok, type HouseholdId, type MeetingRecurrence, type Result } from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdsRepository } from "../households/ports";
import { errorNameOf } from "../logging/error-name";
import type { Reminders } from "../reminders/shell";
import { PRE_MEETING_REMINDER_KEY, preMeetingReminderFor, withoutPreMeetingReminder } from "./pre-meeting-reminder";
import type { MeetingSchedulesRepository } from "./ports";

export type PreMeetingRemindersDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findById">;
  readonly meetingSchedulesRepository: Pick<MeetingSchedulesRepository, "recurrences" | "find">;
  readonly reminders: Pick<Reminders, "scheduleForHousehold" | "heldFor" | "cancel" | "householdsHolding">;
  readonly clock: Clock;
};

export const makePreMeetingReminders = (deps: PreMeetingRemindersDeps) => {
  const { householdsRepository, meetingSchedulesRepository, reminders, clock } = deps;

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

  const findAndRemindBeforeNextMeeting = async (householdId: HouseholdId) => {
    const household = await householdsRepository.findById(householdId);
    if (!household) {
      console.log(`Pre-meeting reminder not scheduled: household ${householdId} not found or not set up`);
      return;
    }
    const schedule = await meetingSchedulesRepository.find(householdId);
    if (!schedule) return;
    const reminded = await remindBeforeNextMeeting(household, schedule.recurrence, clock.now());
    if (!reminded.ok) console.log(`Pre-meeting reminder not scheduled: household ${householdId} is gone`);
  };

  return {
    remindBeforeNextMeeting,

    remindBeforeNextMeetings: async () => {
      const holdingOne = await reminders.householdsHolding(PRE_MEETING_REMINDER_KEY);
      const toRemind = withoutPreMeetingReminder(await meetingSchedulesRepository.recurrences(), holdingOne);
      for (const { householdId } of toRemind) {
        try {
          await findAndRemindBeforeNextMeeting(householdId);
        } catch (error) {
          console.error(`Pre-meeting reminder not scheduled: household ${householdId}, ${errorNameOf(error)}`);
        }
      }
    },
  };
};

export type PreMeetingReminders = ReturnType<typeof makePreMeetingReminders>;
