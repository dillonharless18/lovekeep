import type { DispatchOptions } from "../reminders/dispatch-timer";
import type { Composition } from "./composition";

export const reminderDispatchOf = (composition: Composition): DispatchOptions => ({
  scheduleBeforeEachDispatch: [
    { name: "remindBeforeNextMeetings", run: composition.scheduling.remindBeforeNextMeetings },
    { name: "topUpReminders", run: composition.importantDates.topUpReminders },
  ],
});
