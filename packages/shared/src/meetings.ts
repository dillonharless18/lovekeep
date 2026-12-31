import { z } from "zod";
import { MemberId } from "./households";

export const MeetingId = z.uuid().brand<"MeetingId">();
export type MeetingId = z.infer<typeof MeetingId>;

export const ConsentView = z.object({
  givenAt: z.iso.datetime(),
  recordingMemberId: MemberId,
  members: z.array(z.object({ id: MemberId, name: z.string() })),
});
export type ConsentView = z.infer<typeof ConsentView>;

export const MeetingStatus = z.enum(["in-progress", "ended", "uploaded", "processing", "summarized", "failed"]);
export type MeetingStatus = z.infer<typeof MeetingStatus>;
export type RecordedStatus = Exclude<MeetingStatus, "in-progress" | "ended">;

export const isRecordedStatus = (status: MeetingStatus): status is RecordedStatus =>
  status !== "in-progress" && status !== "ended";

export const ProcessingFailureReason = z.enum([
  "audio-missing",
  "audio-empty",
  "audio-too-large",
  "transcription-unavailable",
  "transcription-failed",
  "analysis-failed",
  "too-many-attempts",
]);
export type ProcessingFailureReason = z.infer<typeof ProcessingFailureReason>;

const AUDIO_UNFIT_TO_KEEP: readonly ProcessingFailureReason[] = ["audio-missing", "audio-empty", "audio-too-large"];

export const keepsAudioAfter = (reason: ProcessingFailureReason) => !AUDIO_UNFIT_TO_KEEP.includes(reason);

export const MAX_PROCESSING_ATTEMPTS = 4;

export const DEV_UNTRANSCRIBABLE_AUDIO = Uint8Array.from("lovekeep-dev-untranscribable-audio", (character) => character.charCodeAt(0));

export const MeetingHeldOn = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("this-phone") }),
  z.object({ kind: z.literal("your-other-phone") }),
  z.object({ kind: z.literal("partners-phone"), name: z.string() }),
]);
export type MeetingHeldOn = z.infer<typeof MeetingHeldOn>;

const UploadSlotNumber = z.int32().nonnegative();

export const MeetingView = z.object({
  id: MeetingId,
  status: MeetingStatus,
  startedAt: z.iso.datetime(),
  consent: ConsentView.nullable(),
  failureReason: ProcessingFailureReason.nullable(),
  heldOn: MeetingHeldOn.optional(),
  uploadSlotNumber: UploadSlotNumber.optional(),
});
export type MeetingView = z.infer<typeof MeetingView>;

export const PAST_MEETINGS_PAGE_SIZE = 20;

export const PastMeetingsQuery = z.object({ before: z.iso.datetime().optional() });
export type PastMeetingsQuery = z.infer<typeof PastMeetingsQuery>;

export const PastMeetings = z.object({
  meetings: z.array(MeetingView).readonly(),
  nextBefore: z.iso.datetime().nullable(),
});
export type PastMeetings = z.infer<typeof PastMeetings>;

export const UploadSlotView = z.object({
  slotNumber: UploadSlotNumber,
  url: z.url(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type UploadSlotView = z.infer<typeof UploadSlotView>;

export const UploadSlotRequest = z.object({ recording: UploadSlotNumber.optional(), after: UploadSlotNumber.optional() });
export type UploadSlotRequest = z.infer<typeof UploadSlotRequest>;

export const MeetingEnd = z.object({ unusedSlotNumber: UploadSlotNumber.optional() });
export type MeetingEnd = z.infer<typeof MeetingEnd>;

export const RecordingDiscard = z.object({ slotNumber: UploadSlotNumber });
export type RecordingDiscard = z.infer<typeof RecordingDiscard>;

export const UPLOAD_SLOT_LIFETIME_MS = 15 * 60_000;
export const MAX_MEETINGS_PER_DAY = 5;

export const LONGEST_MEETING_SECONDS = 3 * 60 * 60;

export const OPEN_SLOT_ENDS_AFTER_MS = 2 * LONGEST_MEETING_SECONDS * 1000;
export const RECORDING_BITS_PER_SECOND = 128_000;
const CONTAINER_HEADROOM = 1.25;
export const MAX_AUDIO_BYTES = Math.ceil(
  ((LONGEST_MEETING_SECONDS * RECORDING_BITS_PER_SECOND) / 8) * CONTAINER_HEADROOM,
);

export type MeetingLookupError = "household-not-set-up" | "meeting-not-found";
export type RecordingMemberError = "consent-missing" | "not-recording-member" | "not-recording-phone";

export type OtherPhoneError = "on-partners-phone" | "on-your-other-phone";

export type MeetingErrors = {
  readonly start: "household-not-set-up" | OtherPhoneError | "too-many-meetings-today";
  readonly get: MeetingLookupError;
  readonly listPast: "household-not-set-up";
  readonly recordConsent: MeetingLookupError | OtherPhoneError | "meeting-not-in-progress";
  readonly revealPrivateTopics: MeetingLookupError | "meeting-not-in-progress";
  readonly end: MeetingLookupError | "meeting-not-in-progress" | "recording-under-way";
  readonly discardRecording: MeetingLookupError | RecordingMemberError | "meeting-not-in-progress" | "upload-slot-changed";
  readonly requestUploadSlot:
    | MeetingLookupError
    | RecordingMemberError
    | "meeting-not-in-progress"
    | "recording-discarded"
    | "upload-slot-changed"
    | "too-many-meetings-today"
    | "no-entitlement";
  readonly confirmUpload:
    | MeetingLookupError
    | RecordingMemberError
    | "audio-not-uploaded"
    | "audio-too-large"
    | "no-entitlement"
    | "recording-discarded";
  readonly retryProcessing:
    | MeetingLookupError
    | "meeting-not-failed"
    | "audio-gone"
    | "too-many-attempts"
    | "no-entitlement";
};
