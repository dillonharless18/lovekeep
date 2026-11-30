import {
  err,
  ok,
  type MeetingErrors,
  type MeetingId,
  type MeetingLookupError,
  type MeetingView,
  type MemberId,
  type Result,
  type UploadSlotView,
} from "@kin/shared";
import type { AudioStore, UploadSlot } from "../audio/ports";
import type { Clock } from "../clock/ports";
import { linkedMemberOf, type Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import type { Job } from "../work-queue/job";
import type { WorkQueue } from "../work-queue/ports";
import {
  decideAudioSweep,
  dailyMeetingsWindowStart,
  decideUploadConfirmation,
  decideUploadSlot,
  recordConsent,
  startUnscheduledMeeting,
  toMeetingsExport,
  toMeetingView,
  type AudioSweep,
  type ConsentRecording,
  type Meeting,
  type MeetingStart,
} from "./core";
import type { MeetingsRepository } from "./ports";

export type MeetingsDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity" | "existingHouseholdIds">;
  readonly meetingsRepository: MeetingsRepository;
  readonly audioStore: AudioStore;
  readonly workQueue: WorkQueue;
  readonly idGenerator: Pick<IdGenerator, "newMeetingId">;
  readonly clock: Clock;
};

export type AudioSweepReport =
  | Extract<AudioSweep, { kind: "refused" }>
  | { readonly kind: "swept"; readonly swept: number; readonly goneWithKeptAudio: number };

export type StartedMeeting = {
  readonly meeting: MeetingView;
  readonly joined: boolean;
};

const startedAs = ({ kind, meeting }: Exclude<MeetingStart, { kind: "refused" }>): StartedMeeting => ({
  meeting: toMeetingView(meeting),
  joined: kind === "join",
});

const toUploadSlotView = (slot: UploadSlot): UploadSlotView => ({
  url: slot.url,
  method: slot.method,
  headers: slot.headers,
  expiresAt: slot.expiresAt.toISOString(),
});

const consentAnswer = (
  meeting: Meeting,
  recording: ConsentRecording,
): Result<MeetingView, MeetingErrors["recordConsent"]> =>
  recording.kind === "not-in-progress"
    ? err("meeting-not-in-progress")
    : ok(toMeetingView({ ...meeting, consent: recording.consent }));

export const makeMeetings = (deps: MeetingsDeps) => {
  const { householdsRepository, meetingsRepository, audioStore, workQueue, idGenerator, clock } = deps;

  const decideStart = async (household: Household) => {
    const now = clock.now();
    const otherMeetingsStartedInADay = await meetingsRepository.countStartedSince(
      household.id,
      dailyMeetingsWindowStart(now),
    );
    const inProgress = await meetingsRepository.inProgressFor(household.id);
    return startUnscheduledMeeting({
      inProgress,
      otherMeetingsStartedInADay,
      id: idGenerator.newMeetingId(),
      householdId: household.id,
      now,
    });
  };

  const meetingAfterConflict = async (householdId: Household["id"], meetingId: MeetingId): Promise<Meeting> => {
    const meeting = await meetingsRepository.find(householdId, meetingId);
    if (!meeting) throw new Error("A Meeting was stored, then wasn't");
    return meeting;
  };

  const loadMeeting = async (
    identity: Identity,
    meetingId: MeetingId,
  ): Promise<
    Result<{ readonly household: Household; readonly meeting: Meeting; readonly member: MemberId }, MeetingLookupError>
  > => {
    const household = await householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const meeting = await meetingsRepository.find(household.id, meetingId);
    if (!meeting) return err("meeting-not-found");
    return ok({ household, meeting, member: linkedMemberOf(household, identity) });
  };

  const audioOf = (meeting: Meeting) => ({ householdId: meeting.householdId, meetingId: meeting.id });

  const answerUploaded = async (uploaded: Meeting, enqueue: readonly Job[]) => {
    for (const job of enqueue) await workQueue.enqueue(job);
    return ok(toMeetingView(uploaded));
  };

  return {
    startUnscheduledMeetingFor: async (
      identity: Identity,
    ): Promise<Result<StartedMeeting, MeetingErrors["start"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");

      const start = await decideStart(household);
      if (start.kind === "refused") return err(start.reason);
      if (start.kind === "join") return ok(startedAs(start));
      const added = await meetingsRepository.add(start.meeting);
      if (added.ok) return ok(startedAs(start));

      const afterConflict = await decideStart(household);
      if (afterConflict.kind === "refused") return err(afterConflict.reason);
      if (afterConflict.kind === "start") throw new Error("A Meeting was in progress, then wasn't");
      return ok(startedAs(afterConflict));
    },

    meetingFor: async (identity: Identity, meetingId: MeetingId): Promise<Result<MeetingView, MeetingErrors["get"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      return loaded.ok ? ok(toMeetingView(loaded.value.meeting)) : loaded;
    },

    recordConsentFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<MeetingView, MeetingErrors["recordConsent"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { household, meeting, member: recordingMemberId } = loaded.value;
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

    requestUploadSlotFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<UploadSlotView, MeetingErrors["requestUploadSlot"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { meeting, member } = loaded.value;

      const now = clock.now();
      const meetingsInADayCountingThisOne = await meetingsRepository.countStartedSince(
        meeting.householdId,
        dailyMeetingsWindowStart(now),
      );
      const decision = decideUploadSlot({ meeting, member, meetingsInADayCountingThisOne, now });
      if (decision.kind === "refused") return err(decision.reason);
      await audioStore.clearUploads(meeting.householdId);
      return ok(toUploadSlotView(await audioStore.uploadSlotFor(audioOf(meeting), decision.expiresAt)));
    },

    confirmUploadFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<MeetingView, MeetingErrors["confirmUpload"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { meeting, member } = loaded.value;
      const decideFor = async (current: Meeting) =>
        decideUploadConfirmation({ meeting: current, member, stored: await audioStore.inspect(audioOf(current)) });

      const confirmation = await decideFor(meeting);
      if (confirmation.kind === "refused") return err(confirmation.reason);
      if (confirmation.kind === "already-uploaded") return answerUploaded(meeting, confirmation.jobsToEnqueue);
      if (confirmation.kind === "discard-too-large") {
        await audioStore.delete(audioOf(meeting));
        return err("audio-too-large");
      }
      const kept = await audioStore.keep(audioOf(meeting), confirmation.audioVersion);
      const keeping = decideUploadConfirmation({ meeting, member, stored: kept });
      if (keeping.kind === "mark-uploaded") {
        const marked = await meetingsRepository.markUploaded(meeting.householdId, meeting.id, keeping.audioVersion);
        if (marked.ok) return answerUploaded(keeping.uploaded, keeping.jobsToEnqueue);
      }

      const reloaded = await meetingAfterConflict(meeting.householdId, meeting.id);
      const afterConflict = decideUploadConfirmation({ meeting: reloaded, member, stored: kept });
      if (afterConflict.kind === "already-uploaded") return answerUploaded(reloaded, afterConflict.jobsToEnqueue);
      if (afterConflict.kind === "refused") return err(afterConflict.reason);
      throw new Error("A Meeting was uploaded, then wasn't");
    },

    sweepAudioWithoutHousehold: async (): Promise<AudioSweepReport> => {
      const holdingAudio = await audioStore.householdsHoldingAudio();
      const existing = await householdsRepository.existingHouseholdIds(holdingAudio.map(({ householdId }) => householdId));
      const sweep = decideAudioSweep(holdingAudio, existing);
      if (sweep.kind === "refused") return sweep;
      for (const householdId of sweep.delete) await audioStore.deleteFor(householdId);
      return { kind: "swept", swept: sweep.delete.length, goneWithKeptAudio: sweep.goneWithKeptAudio };
    },

    householdData: {
      module: "meetings",
      deleteHouseholdData: async (household) => {
        await audioStore.deleteFor(household.id);
        await meetingsRepository.deleteFor(household.id);
      },
      exportHouseholdData: async (household) =>
        toMeetingsExport(await meetingsRepository.allFor(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type Meetings = ReturnType<typeof makeMeetings>;
