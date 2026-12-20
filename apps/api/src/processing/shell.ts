import type { AudioStore, MeetingAudio, ReadSlot } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdsRepository } from "../households/ports";
import { err, ok, type MeetingAnalysis, type Result, type Transcript } from "@kin/shared";
import type { IdGenerator } from "../ids/ports";
import type { Meeting } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { ReminderSchedule } from "../reminders/shell";
import type { SummariesRepository } from "../summaries/ports";
import type { JobRunner } from "../work-queue/ports";
import {
  checkAudio,
  decideProcessingStart,
  processingFailure,
  summaryOf,
  summaryReadyReminder,
  type ProcessingFailure,
  type SummaryItemIds,
} from "./core";
import type { AnalyzedMember, MeetingAnalyzer, Transcriber, TranscriptionError } from "./ports";

export type ProcessingDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findById">;
  readonly meetingsRepository: MeetingsRepository;
  readonly summariesRepository: SummariesRepository;
  readonly audioStore: AudioStore;
  readonly transcriber: Transcriber;
  readonly meetingAnalyzer: MeetingAnalyzer;
  readonly reminders: Pick<ReminderSchedule, "scheduleForHousehold">;
  readonly idGenerator: Pick<IdGenerator, "newDecisionId" | "newActionItemId" | "newMemoryId">;
  readonly clock: Clock;
};

type TranscriptAndAnalysis = { readonly transcript: Transcript; readonly analysis: MeetingAnalysis };

export const makeProcessing = (deps: ProcessingDeps) => {
  const {
    householdsRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    transcriber,
    meetingAnalyzer,
    reminders,
    idGenerator,
    clock,
  } = deps;

  const idsFor = (analysis: MeetingAnalysis): SummaryItemIds => ({
    decisions: analysis.decisions.map(() => idGenerator.newDecisionId()),
    actionItems: analysis.actionItems.map(() => idGenerator.newActionItemId()),
    memories: analysis.memories.map(() => idGenerator.newMemoryId()),
  });

  const endInFailure = async (audio: MeetingAudio, failure: ProcessingFailure) => {
    if (failure.audio === "delete") await audioStore.delete(audio);
    await meetingsRepository.endProcessing(audio.householdId, audio.meetingId, { status: "failed", reason: failure.reason });
  };

  const notifySummaryReady = async (audio: MeetingAudio, now: Date): Promise<Result<void, "household-gone">> => {
    const household = await householdsRepository.findById(audio.householdId);
    if (!household) return err("household-gone");
    return reminders.scheduleForHousehold(household, summaryReadyReminder({ household, meetingId: audio.meetingId, now }));
  };

  const transcribeAndAnalyze = async (
    audio: ReadSlot,
    household: Household,
    members: readonly AnalyzedMember[],
  ): Promise<Result<TranscriptAndAnalysis, TranscriptionError | "analysis-failed">> => {
    const { language } = household;
    const transcribed = await transcriber.transcribe({ audio, language });
    if (!transcribed.ok) return transcribed;
    const analyzed = await meetingAnalyzer.analyze({ transcript: transcribed.value, members, language });
    return analyzed.ok ? ok({ transcript: transcribed.value, analysis: analyzed.value }) : analyzed;
  };

  const finishWithSummary = async (
    audio: MeetingAudio,
    meeting: Meeting,
    household: Household,
    { transcript, analysis }: TranscriptAndAnalysis,
    now: Date,
  ) => {
    const summary = summaryOf({ meeting, household, transcript, analysis, ids: idsFor(analysis), now });
    const saved = await summariesRepository.save(summary);
    if (!saved.ok) return;
    await audioStore.delete(audio);
    const summarized = await meetingsRepository.endProcessing(meeting.householdId, meeting.id, { status: "summarized" });
    if (summarized.ok) await notifySummaryReady(audio, now);
  };

  const processMeeting: JobRunner = async (job) => {
    const now = clock.now();
    const start = decideProcessingStart({
      household: await householdsRepository.findById(job.householdId),
      meeting: await meetingsRepository.find(job.householdId, job.meetingId),
      now,
    });
    if (start.kind === "skip") return;
    const { household, meeting, members } = start;
    const claimed = await meetingsRepository.startProcessing(meeting.householdId, meeting.id);
    if (!claimed.ok) return;

    const audio: MeetingAudio = { householdId: meeting.householdId, meetingId: meeting.id };
    const check = checkAudio(await audioStore.readSlotFor(audio, start.audioVersion, start.readSlotExpiresAt));
    if (check.kind === "fail") return endInFailure(audio, check.failure);

    const transcriptAndAnalysis = await transcribeAndAnalyze(check.audio, household, members);
    if (!transcriptAndAnalysis.ok) return endInFailure(audio, processingFailure(transcriptAndAnalysis.error));
    await finishWithSummary(audio, meeting, household, transcriptAndAnalysis.value, now);
  };

  return { processMeeting };
};

export type Processing = ReturnType<typeof makeProcessing>;
