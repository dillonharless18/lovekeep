import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeMeetingSchedulesRepository } from "./fake-meeting-schedules-repository";
import { meetingScheduleExportSection, meetingScheduleOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Meeting Schedule over the in-memory fake",
  async () =>
    meetingScheduleOwnerSubject({
      meetingSchedulesRepository: makeFakeMeetingSchedulesRepository(),
      householdsRepository: makeFakeHouseholdsRepository(),
    }),
  meetingScheduleExportSection,
);
