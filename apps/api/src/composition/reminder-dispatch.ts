import type { ImportantDates } from "../important-dates/shell";
import type { DispatchOptions } from "../reminders/dispatch-round";
import type { PreMeetingReminders } from "../scheduling/pre-meeting-reminders";

export const reminderDispatchOf = (passes: {
  readonly preMeetingReminders: Pick<PreMeetingReminders, "remindBeforeNextMeetings">;
  readonly importantDates: Pick<ImportantDates, "topUpReminders">;
}): DispatchOptions => ({
  scheduleBeforeEachDispatch: [
    { name: "remindBeforeNextMeetings", run: passes.preMeetingReminders.remindBeforeNextMeetings },
    { name: "topUpReminders", run: passes.importantDates.topUpReminders },
  ],
});
