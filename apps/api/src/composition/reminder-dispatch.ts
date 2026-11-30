import type { DispatchOptions } from "../reminders/dispatch-round";
import type { Composition } from "./composition";

export const reminderDispatchOf = (composition: Pick<Composition, "scheduling" | "importantDates">): DispatchOptions => ({
  scheduleBeforeEachDispatch: [
    { name: "remindBeforeNextMeetings", run: composition.scheduling.remindBeforeNextMeetings },
    { name: "topUpReminders", run: composition.importantDates.topUpReminders },
  ],
});
