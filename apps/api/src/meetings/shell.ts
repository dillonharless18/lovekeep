import { err, ok, type MeetingErrors, type MeetingId, type MeetingView, type Result } from "@kin/shared";
import type { Clock } from "../clock/ports";
import { linkedMemberOf, type Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  recordConsent,
  startUnscheduledMeeting,
  toMeetingsExport,
  toMeetingView,
  type ConsentRecording,
  type Meeting,
  type MeetingStart,
} from "./core";
import type { MeetingsRepository } from "./ports";

export type MeetingsDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly meetingsRepository: MeetingsRepository;
  readonly idGenerator: Pick<IdGenerator, "newMeetingId">;
  readonly clock: Clock;
};

export type StartedMeeting = {
  readonly meeting: MeetingView;
  readonly joined: boolean;
};

const startedAs = ({ kind, meeting }: MeetingStart): StartedMeeting => ({
  meeting: toMeetingView(meeting),
  joined: kind === "join",
});

const consentAnswer = (
  meeting: Meeting,
  recording: ConsentRecording,
): Result<MeetingView, MeetingErrors["recordConsent"]> =>
  recording.kind === "not-in-progress"
    ? err("meeting-not-in-progress")
    : ok(toMeetingView({ ...meeting, consent: recording.consent }));

export const makeMeetings = (deps: MeetingsDeps) => {
  const { householdsRepository, meetingsRepository, idGenerator, clock } = deps;

  const decideStart = async (household: Household) =>
    startUnscheduledMeeting({
      inProgress: await meetingsRepository.inProgressFor(household.id),
      id: idGenerator.newMeetingId(),
      householdId: household.id,
      now: clock.now(),
    });

  const meetingAfterConflict = async (householdId: Household["id"], meetingId: MeetingId): Promise<Meeting> => {
    const meeting = await meetingsRepository.find(householdId, meetingId);
    if (!meeting) throw new Error("A Meeting was stored, then wasn't");
    return meeting;
  };

  return {
    startUnscheduledMeetingFor: async (
      identity: Identity,
    ): Promise<Result<StartedMeeting, MeetingErrors["start"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");

      const start = await decideStart(household);
      if (start.kind === "join") return ok(startedAs(start));
      const added = await meetingsRepository.add(start.meeting);
      if (added.ok) return ok(startedAs(start));

      const afterConflict = await decideStart(household);
      if (afterConflict.kind !== "join") throw new Error("A Meeting was in progress, then wasn't");
      return ok(startedAs(afterConflict));
    },

    recordConsentFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<MeetingView, MeetingErrors["recordConsent"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const meeting = await meetingsRepository.find(household.id, meetingId);
      if (!meeting) return err("meeting-not-found");

      const recordingMemberId = linkedMemberOf(household, identity);
      const decideConsent = (current: Meeting) =>
        recordConsent({ meeting: current, members: household.members, recordingMemberId, now: clock.now() });

      const recording = decideConsent(meeting);
      if (recording.kind !== "record") return consentAnswer(meeting, recording);
      const added = await meetingsRepository.addConsent(household.id, meeting.id, recording.consent);
      if (added.ok) return consentAnswer(meeting, recording);

      const reloaded = await meetingAfterConflict(household.id, meeting.id);
      const afterConflict = decideConsent(reloaded);
      if (afterConflict.kind === "record") throw new Error("Consent was refused, then could be recorded");
      return consentAnswer(reloaded, afterConflict);
    },

    householdData: {
      module: "meetings",
      deleteHouseholdData: (household) => meetingsRepository.deleteFor(household.id),
      exportHouseholdData: async (household) =>
        toMeetingsExport(await meetingsRepository.allFor(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type Meetings = ReturnType<typeof makeMeetings>;
