import type { Language, MeetingAnalysis, MemberId, Result, Transcript } from "@kin/shared";
import type { ReadSlot } from "../audio/ports";

export type TranscriptionRequest = {
  readonly audio: ReadSlot;
  readonly language: Language;
};

export type Transcriber = {
  readonly transcribe: (request: TranscriptionRequest) => Promise<Result<Transcript, "transcription-failed">>;
};

export type AnalyzedMember = {
  readonly id: MemberId;
  readonly name: string;
};

export type AnalysisRequest = {
  readonly transcript: Transcript;
  readonly members: readonly AnalyzedMember[];
  readonly language: Language;
};

export type MeetingAnalyzer = {
  readonly analyze: (request: AnalysisRequest) => Promise<Result<MeetingAnalysis, "analysis-failed">>;
};
