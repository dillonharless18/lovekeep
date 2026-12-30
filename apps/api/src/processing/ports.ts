import type { Language, MeetingAnalysis, Result, Transcript } from "@lovekeep/shared";
import type { ReadSlot } from "../audio/ports";
import type { MeetingToAnalyze } from "./model-analysis";

export type TranscriptionRequest = {
  readonly audio: ReadSlot;
  readonly language: Language;
};

export type TranscriptionError = "transcription-unavailable" | "transcription-failed";

export type Transcriber = {
  readonly transcribe: (request: TranscriptionRequest) => Promise<Result<Transcript, TranscriptionError>>;
};

export type AnalysisRequest = MeetingToAnalyze;

export type MeetingAnalyzer = {
  readonly analyze: (request: AnalysisRequest) => Promise<Result<MeetingAnalysis, "analysis-failed">>;
};
