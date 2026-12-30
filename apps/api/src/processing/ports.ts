import type { Language, MeetingAnalysis, MemberId, MemberName, Result, Transcript } from "@lovekeep/shared";
import type { ReadSlot, SlotAudio } from "../audio/ports";

export type TranscriptionRequest = {
  readonly recording: SlotAudio;
  readonly audio: ReadSlot;
  readonly language: Language;
};

export type TranscriptionError = "transcription-unavailable" | "transcription-failed";

export type Transcriber = {
  readonly transcribe: (request: TranscriptionRequest) => Promise<Result<Transcript, TranscriptionError>>;
};

export type AnalyzedMember = {
  readonly id: MemberId;
  readonly name: MemberName;
};

export type AnalysisRequest = {
  readonly transcript: Transcript;
  readonly members: readonly AnalyzedMember[];
  readonly language: Language;
};

export type MeetingAnalyzer = {
  readonly analyze: (request: AnalysisRequest) => Promise<Result<MeetingAnalysis, "analysis-failed">>;
};
