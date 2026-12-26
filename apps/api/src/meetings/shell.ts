import {
  err,
  ok,
  type MeetingErrors,
  type MeetingId,
  type MeetingLookupError,
  type MeetingView,
  type PastMeetings,
  type MemberId,
  type Result,
  type UploadSlotView,
} from "@kin/shared";
import type { AudioStore, StoredAudio, UploadSlot } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { EntitlementProvider } from "../entitlements/ports";
import { linkedMemberOf, type Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import type { Job } from "../work-queue/job";
import type { WorkQueue } from "../work-queue/ports";
import {
  dailyMeetingsWindow,
  dailyMeetingsWindowUpTo,
  decideConfirmationAfterConflict,
  decideEnding,
  decideRetry,
  decideRetryAfterConflict,
  decideUploadConfirmation,
  decideUploadSlot,
  isOverdue,
  pastMeetingsPage,
  pastMeetingsQuery,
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
  readonly audioStore: AudioStore;
  readonly workQueue: WorkQueue;
  readonly entitlementProvider: EntitlementProvider;
  readonly idGenerator: Pick<IdGenerator, "newMeetingId">;
  readonly clock: Clock;
};

const ATTEMPTS = 3;

const settling = async <Settled>(attempt: () => Promise<Settled | "changed-meanwhile">, neverSettled: string): Promise<Settled> => {
  for (let made = 1; made <= ATTEMPTS; made += 1) {
    const outcome = await attempt();
    if (outcome !== "changed-meanwhile") return outcome;
  }
  throw new Error(neverSettled);
};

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
  const { householdsRepository, meetingsRepository, audioStore, workQueue, entitlementProvider, idGenerator, clock } =
    deps;

  const endingOverdue = async (load: () => Promise<Meeting | undefined>) => {
    const now = clock.now();
    const meeting = await load();
    if (!meeting || !isOverdue(meeting, now)) return meeting;
    await meetingsRepository.end(meeting.householdId, meeting.id, now);
    return load();
  };

  const decideStart = async (household: Household) => {
    const now = clock.now();
    const otherConsentedMeetingsInADay = await meetingsRepository.countConsentedStartedIn(
      household.id,
      dailyMeetingsWindow(now),
    );
    const inProgress = await endingOverdue(() => meetingsRepository.inProgressFor(household.id));
    return startUnscheduledMeeting({
      inProgress,
      otherConsentedMeetingsInADay,
      id: idGenerator.newMeetingId(),
      householdId: household.id,
      now,
    });
  };

  const reloadMeeting = async (householdId: Household["id"], meetingId: MeetingId): Promise<Meeting> => {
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
    const meeting = await endingOverdue(() => meetingsRepository.find(household.id, meetingId));
    if (!meeting) return err("meeting-not-found");
    return ok({ household, meeting, member: linkedMemberOf(household, identity) });
  };

  const audioOf = (meeting: Meeting) => ({ householdId: meeting.householdId, meetingId: meeting.id });

  const changeUploadSlot = ({ householdId, id }: Meeting, heldUntil: Date | undefined, until: Date | undefined) =>
    meetingsRepository.changeUploadSlot(householdId, id, { heldUntil, until });

  const openUploadSlot = async (meeting: Meeting, until: Date): Promise<Result<void, "upload-slot-changed">> => {
    const kept = await audioStore.inspectKept(audioOf(meeting));
    if (!kept) return changeUploadSlot(meeting, meeting.uploadSlotUntil, until);
    const closed = await changeUploadSlot(meeting, meeting.uploadSlotUntil, undefined);
    if (!closed.ok) return closed;
    await audioStore.deleteKept(audioOf(meeting), kept.version);
    return changeUploadSlot(meeting, undefined, until);
  };

  const answerUploaded = async (uploaded: Meeting, enqueue: readonly Job[]) => {
    for (const job of enqueue) await workQueue.enqueue(job);
    return ok(toMeetingView(uploaded));
  };

  const entitlementInputsOf = async (householdId: Household["id"]) => ({
    householdMeetings: await meetingsRepository.allFor(householdId),
    subscription: await entitlementProvider.subscriptionStatusOf(householdId),
  });
  type HouseholdEntitlement = Awaited<ReturnType<typeof entitlementInputsOf>>;

  const decideSlot = async (meeting: Meeting, member: MemberId) => {
    const now = clock.now();
    const consentedMeetingsInADayCountingThisOne = await meetingsRepository.countConsentedStartedIn(meeting.householdId, dailyMeetingsWindowUpTo(meeting, now));
    return decideUploadSlot({ meeting, member, consentedMeetingsInADayCountingThisOne, ...(await entitlementInputsOf(meeting.householdId)), now });
  };

  const answerAfterConflict = async (meeting: Meeting, member: MemberId, entitlement: HouseholdEntitlement) => {
    const reloaded = await reloadMeeting(meeting.householdId, meeting.id);
    const afterConflict = decideConfirmationAfterConflict({ meeting: reloaded, member, ...entitlement });
    if (afterConflict.kind === "already-uploaded") return answerUploaded(reloaded, afterConflict.jobsToEnqueue);
    return err(afterConflict.reason);
  };

  const discardUnentitled = async (meeting: Meeting, member: MemberId, upload: StoredAudio | undefined, entitlement: HouseholdEntitlement) => {
    const audio = audioOf(meeting);
    const kept = await audioStore.inspectKept(audio);
    const closed = await changeUploadSlot(meeting, meeting.uploadSlotUntil, undefined);
    if (!closed.ok) return answerAfterConflict(meeting, member, entitlement);
    if (kept) await audioStore.deleteKept(audio, kept.version);
    if (upload) await audioStore.deleteUpload(audio, upload.version);
    return err("no-entitlement");
  };

  const keepAndMarkUploaded = async (meeting: Meeting, member: MemberId, audioVersion: string, entitlement: HouseholdEntitlement) => {
    const kept = await audioStore.keep(audioOf(meeting), audioVersion);
    const keeping = decideUploadConfirmation({ meeting, member, stored: kept, ...entitlement });
    if (keeping.kind !== "mark-uploaded") return answerAfterConflict(meeting, member, entitlement);
    const marked = await meetingsRepository.markUploaded(meeting.householdId, meeting.id, keeping.upload, keeping.barredBy);
    if (!marked.ok && marked.error === "no-entitlement") return discardUnentitled(meeting, member, undefined, entitlement);
    if (!marked.ok) return answerAfterConflict(meeting, member, entitlement);
    return answerUploaded(keeping.uploaded, keeping.jobsToEnqueue);
  };

  const answerRetry = async (meeting: Meeting): Promise<Result<MeetingView, MeetingErrors["retryProcessing"]>> => {
    const entitlement = await entitlementInputsOf(meeting.householdId);
    const retry = decideRetry({ meeting, ...entitlement });
    if (retry.kind === "refused") return err(retry.reason);
    if (retry.kind === "answer-as-is") return ok(toMeetingView(meeting));
    const retried = await meetingsRepository.retryProcessing(meeting.householdId, meeting.id, retry.barredBy);
    if (retried.ok) return answerUploaded(retry.retried, retry.jobsToEnqueue);
    if (retried.error === "no-entitlement") return err(retried.error);

    const reloaded = await reloadMeeting(meeting.householdId, meeting.id);
    const afterConflict = decideRetryAfterConflict({ meeting: reloaded, ...entitlement });
    if (afterConflict.kind === "refused") return err(afterConflict.reason);
    return ok(toMeetingView(reloaded));
  };

  return {
    startUnscheduledMeetingFor: async (
      identity: Identity,
    ): Promise<Result<StartedMeeting, MeetingErrors["start"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");

      return settling(async () => {
        const start = await decideStart(household);
        if (start.kind === "refused") return err(start.reason);
        if (start.kind === "join") return ok(startedAs(start));
        const added = await meetingsRepository.add(start.meeting);
        return added.ok ? ok(startedAs(start)) : "changed-meanwhile";
      }, "Other Meetings kept starting and ending");
    },

    meetingFor: async (identity: Identity, meetingId: MeetingId): Promise<Result<MeetingView, MeetingErrors["get"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      return loaded.ok ? ok(toMeetingView(loaded.value.meeting)) : loaded;
    },

    pastMeetingsFor: async (
      identity: Identity,
      before?: Date,
    ): Promise<Result<PastMeetings, MeetingErrors["listPast"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      return ok(pastMeetingsPage(await meetingsRepository.newestPageFor(household.id, pastMeetingsQuery(before))));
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

      const reloaded = await reloadMeeting(household.id, meeting.id);
      const afterConflict = decideConsent(reloaded);
      if (afterConflict.kind === "record") throw new Error("Consent was refused, then could be recorded");
      return consentAnswer(reloaded, afterConflict);
    },

    endMeetingFor: async (identity: Identity, meetingId: MeetingId): Promise<Result<MeetingView, MeetingErrors["end"]>> =>
      settling(async () => {
        const loaded = await loadMeeting(identity, meetingId);
        if (!loaded.ok) return loaded;
        const { meeting } = loaded.value;
        const now = clock.now();
        const ending = decideEnding(meeting, now);
        if (ending.kind === "refused") return err(ending.reason);
        if (ending.kind === "answer-as-is") return ok(toMeetingView(meeting));
        const stored = await meetingsRepository.end(meeting.householdId, meeting.id, now);
        return stored.ok ? ok(toMeetingView(await reloadMeeting(meeting.householdId, meeting.id))) : "changed-meanwhile";
      }, "The Meeting kept changing while it was being ended"),

    requestUploadSlotFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<UploadSlotView, MeetingErrors["requestUploadSlot"]>> =>
      settling(async () => {
        const loaded = await loadMeeting(identity, meetingId);
        if (!loaded.ok) return loaded;
        const { meeting, member } = loaded.value;
        const decision = await decideSlot(meeting, member);
        if (decision.kind === "refused") return err(decision.reason);
        const opened = await openUploadSlot(meeting, decision.expiresAt);
        if (!opened.ok) return "changed-meanwhile";
        await audioStore.clearUploads(meeting.householdId, decision.keepsUploadsOf);
        return ok(toUploadSlotView(await audioStore.uploadSlotFor(audioOf(meeting), decision.expiresAt)));
      }, "The Meeting's upload slot kept changing"),

    confirmUploadFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<MeetingView, MeetingErrors["confirmUpload"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { meeting, member } = loaded.value;
      const stored = await audioStore.inspect(audioOf(meeting));
      const entitlement = await entitlementInputsOf(meeting.householdId);
      const confirmation = decideUploadConfirmation({ meeting, member, stored, ...entitlement });
      if (confirmation.kind === "refused") return err(confirmation.reason);
      if (confirmation.kind === "already-uploaded") return answerUploaded(meeting, confirmation.jobsToEnqueue);
      if (confirmation.kind === "discard-unentitled") return discardUnentitled(meeting, member, stored, entitlement);
      if (confirmation.kind === "discard-too-large") {
        await audioStore.deleteUpload(audioOf(meeting), confirmation.version);
        return err("audio-too-large");
      }
      return keepAndMarkUploaded(meeting, member, confirmation.upload.audioVersion, entitlement);
    },

    retryProcessingFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<MeetingView, MeetingErrors["retryProcessing"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      return loaded.ok ? answerRetry(loaded.value.meeting) : loaded;
    },

    householdData: {
      module: "meetings",
      deleteHouseholdData: async (household) => {
        await audioStore.deleteFor(household.id);
        await meetingsRepository.deleteFor(household.id);
      },
      exportHouseholdData: async (household) =>
        toMeetingsExport(await meetingsRepository.allFor(household.id), clock.now()),
    } satisfies HouseholdDataOwner,
  };
};

export type Meetings = ReturnType<typeof makeMeetings>;
