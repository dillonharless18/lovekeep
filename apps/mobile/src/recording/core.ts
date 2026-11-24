import type { MeetingErrors } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type GetMeetingError = MeetingErrors["get"] | RequestFailure;
export type RequestUploadSlotError = MeetingErrors["requestUploadSlot"] | RequestFailure;
export type ConfirmUploadError = MeetingErrors["confirmUpload"] | RequestFailure;
