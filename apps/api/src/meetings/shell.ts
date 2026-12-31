import {
  err,
  ok,
  type MeetingEnd,
  type MeetingErrors,
  type MeetingId,
  type MeetingLookupError,
  type MeetingView,
  type PastMeetings,
  type PhoneId,
  type Result,
  type UploadSlotRequest,
  type UploadSlotView,
} from "@lovekeep/shared";
import type { AudioStore, SlotAudio, UploadSlot } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { EntitlementProvider } from "../entitlements/ports";
import type { Household } from "../households/core";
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
  decideRecordingDiscard,
  decideReveal,
  decideRetry,
  decideRetryAfterConflict,
  decideUploadConfirmation,
  decideUploadSlot,
  isOverdue,
  pastMeetingsPage,
  pastMeetingsQuery,
  recordConsent,
  slotLeftUnused,
  startUnscheduledMeeting,
  toMeetingsExport,
  toMeetingView,
  toMeetingViewFor,
  uploadSlotOf,
  closedUploadSlot,
  type ConsentRecording,
  type Meeting,
  type MeetingStart,
} from "./core";
import { phoneOf, type MeetingPhone } from "./held-on";
import { moveToNextUploadSlot } from "./next-upload-slot";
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

const startedAs = (
  { kind, meeting }: Exclude<MeetingStart, { kind: "refused" }>,
  phone: MeetingPhone,
  { members }: Household,
): StartedMeeting => ({
  meeting: toMeetingViewFor(meeting, phone, members),
  joined: kind === "join",
});

const toUploadSlotView = ({ slotNumber }: SlotAudio, slot: UploadSlot): UploadSlotView => ({
  slotNumber,
  url: slot.url,
  method: slot.method,
  headers: slot.headers,
  expiresAt: slot.expiresAt.toISOString(),
});

const consentAnswer = (
  meeting: Meeting,
  recording: ConsentRecording,
  phone: MeetingPhone,
  { members }: Household,
): Result<MeetingView, MeetingErrors["recordConsent"]> =>
  recording.kind === "refused"
    ? err(recording.reason)
    : ok(toMeetingViewFor({ ...meeting, consent: recording.consent }, phone, members));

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

  const decideStart = async (household: Household, startedOn: MeetingPhone) => {
    const now = clock.now();
    const otherMeetingsCountedInADay = await meetingsRepository.countTowardsTheDailyLimit(
      household.id,
      dailyMeetingsWindow(now),
    );
    const inProgress = await endingOverdue(() => meetingsRepository.inProgressFor(household.id));
    return startUnscheduledMeeting({
      inProgress,
      otherMeetingsCountedInADay,
      id: idGenerator.newMeetingId(),
      householdId: household.id,
      startedOn,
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
    phoneId?: PhoneId,
  ): Promise<
    Result<{ readonly household: Household; readonly meeting: Meeting; readonly phone: MeetingPhone }, MeetingLookupError>
  > => {
    const household = await householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const meeting = await endingOverdue(() => meetingsRepository.find(household.id, meetingId));
    if (!meeting) return err("meeting-not-found");
    return ok({ household, meeting, phone: phoneOf(household, identity, phoneId) });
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

  const decideSlot = async (meeting: Meeting, phone: MeetingPhone, request: UploadSlotRequest | undefined) => {
    const now = clock.now();
    const meetingsCountedInADayWithThisOne = await meetingsRepository.countTowardsTheDailyLimit(meeting.householdId, dailyMeetingsWindowUpTo(meeting, now));
    return decideUploadSlot({ meeting, phone, ...request, meetingsCountedInADayWithThisOne, ...(await entitlementInputsOf(meeting.householdId)), now });
  };

  const answerAfterConflict = async (meeting: Meeting, phone: MeetingPhone, entitlement: HouseholdEntitlement) => {
    const reloaded = await reloadMeeting(meeting.householdId, meeting.id);
    const afterConflict = decideConfirmationAfterConflict({ meeting: reloaded, phone, ...entitlement });
    if (afterConflict.kind === "already-uploaded") return answerUploaded(reloaded, afterConflict.jobsToEnqueue);
    await audioStore.deleteEarlier(uploadSlotOf(reloaded));
    return err(afterConflict.reason);
  };

  const discard = async (meeting: Meeting, phone: MeetingPhone, reason: "no-entitlement" | "audio-too-large", entitlement: HouseholdEntitlement) => {
    const closed = await moveToNextUploadSlot(deps, meeting, closedUploadSlot(meeting));
    return closed.ok ? err(reason) : answerAfterConflict(meeting, phone, entitlement);
  };

  const keepAndMarkUploaded = async (meeting: Meeting, phone: MeetingPhone, entitlement: HouseholdEntitlement) => {
    const slot = uploadSlotOf(meeting);
    const kept = await audioStore.keep(slot);
    const keeping = decideUploadConfirmation({ meeting, phone, stored: kept, ...entitlement });
    if (keeping.kind === "discard-too-large") return discard(meeting, phone, "audio-too-large", entitlement);
    if (keeping.kind !== "mark-uploaded") return answerAfterConflict(meeting, phone, entitlement);
    const marked = await meetingsRepository.markUploaded(meeting.householdId, meeting.id, slot.slotNumber, keeping.barredBy);
    if (!marked.ok && marked.error === "no-entitlement") return discard(meeting, phone, marked.error, entitlement);
    if (!marked.ok) return answerAfterConflict(meeting, phone, entitlement);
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
      phoneId?: PhoneId,
    ): Promise<Result<StartedMeeting, MeetingErrors["start"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");

      const phone = phoneOf(household, identity, phoneId);
      return settling(async () => {
        const start = await decideStart(household, phone);
        if (start.kind === "refused") return err(start.reason);
        if (start.kind === "join") return ok(startedAs(start, phone, household));
        const added = await meetingsRepository.add(start.meeting);
        return added.ok ? ok(startedAs(start, phone, household)) : "changed-meanwhile";
      }, "Other Meetings kept starting and ending");
    },

    meetingFor: async (
      identity: Identity,
      meetingId: MeetingId,
      phoneId?: PhoneId,
    ): Promise<Result<MeetingView, MeetingErrors["get"]>> => {
      const loaded = await loadMeeting(identity, meetingId, phoneId);
      if (!loaded.ok) return loaded;
      const { meeting, phone, household } = loaded.value;
      return ok(toMeetingViewFor(meeting, phone, household.members));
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
      phoneId?: PhoneId,
    ): Promise<Result<MeetingView, MeetingErrors["recordConsent"]>> => {
      const loaded = await loadMeeting(identity, meetingId, phoneId);
      if (!loaded.ok) return loaded;
      const { household, meeting, phone } = loaded.value;
      const decideConsent = (current: Meeting) =>
        recordConsent({ meeting: current, members: household.members, phone, now: clock.now() });

      const recording = decideConsent(meeting);
      if (recording.kind !== "record") return consentAnswer(meeting, recording, phone, household);
      const added = await meetingsRepository.addConsent(household.id, meeting.id, recording.consent, recording.startersPhoneId);
      if (added.ok) return consentAnswer(meeting, recording, phone, household);

      const reloaded = await reloadMeeting(household.id, meeting.id);
      const afterConflict = decideConsent(reloaded);
      if (afterConflict.kind === "record") throw new Error("Consent was refused, then could be recorded");
      return consentAnswer(reloaded, afterConflict, phone, household);
    },

    revealPrivateTopicsFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<void, MeetingErrors["revealPrivateTopics"]>> => {
      const loaded = await loadMeeting(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { household, meeting, phone } = loaded.value;
      const reveal = decideReveal(meeting, phone.memberId, clock.now());
      if (!reveal.ok) return reveal;
      return meetingsRepository.addReveal(household.id, meeting.id, reveal.value);
    },

    endMeetingFor: async (
      identity: Identity,
      meetingId: MeetingId,
      phoneId?: PhoneId,
      { unusedSlotNumber }: MeetingEnd = {},
    ): Promise<Result<MeetingView, MeetingErrors["end"]>> =>
      settling(async () => {
        const loaded = await loadMeeting(identity, meetingId, phoneId);
        if (!loaded.ok) return loaded;
        const { meeting, phone } = loaded.value;
        const now = clock.now();
        const unusedSlot = slotLeftUnused(meeting, phone, unusedSlotNumber);
        const ending = decideEnding(meeting, now, unusedSlot);
        if (ending.kind === "refused") return err(ending.reason);
        if (ending.kind === "answer-as-is") return ok(toMeetingView(meeting));
        const stored = await meetingsRepository.end(meeting.householdId, meeting.id, now, unusedSlot);
        return stored.ok ? ok(toMeetingView(await reloadMeeting(meeting.householdId, meeting.id))) : "changed-meanwhile";
      }, "The Meeting kept changing while it was being ended"),

    discardRecordingFor: async (
      identity: Identity,
      meetingId: MeetingId,
      recordingNumber: number,
      phoneId?: PhoneId,
    ): Promise<Result<MeetingView, MeetingErrors["discardRecording"]>> =>
      settling(async () => {
        const loaded = await loadMeeting(identity, meetingId, phoneId);
        if (!loaded.ok) return loaded;
        const { meeting, phone } = loaded.value;
        const discarding = decideRecordingDiscard(meeting, phone, recordingNumber);
        if (discarding.kind === "refused") return err(discarding.reason);
        if (discarding.kind === "discard") {
          const stored = await meetingsRepository.discardRecording(meeting.householdId, meetingId, uploadSlotOf(meeting).slotNumber);
          if (!stored.ok) return "changed-meanwhile";
        }
        const discarded = await reloadMeeting(meeting.householdId, meetingId);
        await audioStore.deleteEarlier(uploadSlotOf(discarded));
        return ok(toMeetingView(discarded));
      }, "The Meeting kept changing while its recording was being discarded"),

    requestUploadSlotFor: async (
      identity: Identity,
      meetingId: MeetingId,
      phoneId?: PhoneId,
      request?: UploadSlotRequest,
    ): Promise<Result<UploadSlotView, MeetingErrors["requestUploadSlot"]>> =>
      settling(async () => {
        const loaded = await loadMeeting(identity, meetingId, phoneId);
        if (!loaded.ok) return loaded;
        const { meeting, phone } = loaded.value;
        const decision = await decideSlot(meeting, phone, request);
        if (decision.kind === "refused") return err(decision.reason);
        const { expiresAt, recordingNumber, startersPhoneId } = decision;
        const opened = await moveToNextUploadSlot(deps, meeting, { until: expiresAt, recordingNumber, ...(startersPhoneId ? { startersPhoneId } : {}) });
        if (!opened.ok) return "changed-meanwhile";
        await audioStore.clearUploads(meeting.householdId, decision.clearsUploadsUpTo);
        return ok(toUploadSlotView(opened.value, await audioStore.uploadSlotFor(opened.value, expiresAt)));
      }, "The Meeting's upload slot kept changing"),

    confirmUploadFor: async (
      identity: Identity,
      meetingId: MeetingId,
      phoneId?: PhoneId,
    ): Promise<Result<MeetingView, MeetingErrors["confirmUpload"]>> => {
      const loaded = await loadMeeting(identity, meetingId, phoneId);
      if (!loaded.ok) return loaded;
      const { meeting, phone } = loaded.value;
      const stored = await audioStore.inspect(uploadSlotOf(meeting));
      const entitlement = await entitlementInputsOf(meeting.householdId);
      const confirmation = decideUploadConfirmation({ meeting, phone, stored, ...entitlement });
      if (confirmation.kind === "refused") return err(confirmation.reason);
      if (confirmation.kind === "already-uploaded") return answerUploaded(meeting, confirmation.jobsToEnqueue);
      if (confirmation.kind === "discard-unentitled") return discard(meeting, phone, "no-entitlement", entitlement);
      if (confirmation.kind === "discard-too-large") return discard(meeting, phone, "audio-too-large", entitlement);
      return keepAndMarkUploaded(meeting, phone, entitlement);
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
