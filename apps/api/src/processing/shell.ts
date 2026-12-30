import type { AudioStore, MeetingAudio, ReadSlot, SlotAudio } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdsRepository } from "../households/ports";
import { err, ok, type MeetingAnalysis, type Result, type Transcript } from "@lovekeep/shared";
import type { IdGenerator } from "../ids/ports";
import { uploadSlotOf, type ProcessingLease } from "../meetings/core";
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
  type ProcessingStart,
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

type StartedProcessing = Extract<ProcessingStart, { kind: "start" }>;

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

  const endInFailure = async (audio: MeetingAudio, lease: ProcessingLease, failure: ProcessingFailure) => {
    if (failure.audio === "delete") await audioStore.delete(audio);
    await meetingsRepository.endProcessing(audio.householdId, audio.meetingId, lease, {
      status: "failed",
      reason: failure.reason,
    });
  };

  const notifySummaryReady = async (audio: MeetingAudio, now: Date): Promise<Result<void, "household-gone">> => {
    const household = await householdsRepository.findById(audio.householdId);
    if (!household) return err("household-gone");
    return reminders.scheduleForHousehold(household, summaryReadyReminder({ household, meetingId: audio.meetingId, now }));
  };

  const transcribeAndAnalyze = async (
    recording: SlotAudio,
    audio: ReadSlot,
    household: Household,
    members: readonly AnalyzedMember[],
  ): Promise<Result<TranscriptAndAnalysis, TranscriptionError | "analysis-failed">> => {
    const { language } = household;
    const transcribed = await transcriber.transcribe({ recording, audio, language });
    if (!transcribed.ok) return transcribed;
    const analyzed = await meetingAnalyzer.analyze({ transcript: transcribed.value, members, language });
    return analyzed.ok ? ok({ transcript: transcribed.value, analysis: analyzed.value }) : analyzed;
  };

  const finishWithSummary = async (
    audio: MeetingAudio,
    start: StartedProcessing,
    { transcript, analysis }: TranscriptAndAnalysis,
  ) => {
    const { meeting, household, lease } = start;
    const summary = summaryOf({ meeting, household, transcript, analysis, ids: idsFor(analysis), now: lease.now });
    const saved = await summariesRepository.save(summary, lease);
    if (!saved.ok) return;
    const summarized = await meetingsRepository.endProcessing(meeting.householdId, meeting.id, lease, {
      status: "summarized",
    });
    if (!summarized.ok) return;
    await audioStore.delete(audio);
    await notifySummaryReady(audio, lease.now);
  };

  const processMeeting: JobRunner = async (job) => {
    const now = clock.now();
    const start = decideProcessingStart({
      household: await householdsRepository.findById(job.householdId),
      meeting: await meetingsRepository.find(job.householdId, job.meetingId),
      now,
    });
    const audio: MeetingAudio = { householdId: job.householdId, meetingId: job.meetingId };
    if (start.kind === "skip") return;
    if (start.kind === "delete-leftover-audio") return audioStore.delete(audio);
    const claimed = await meetingsRepository.startProcessing(job.householdId, job.meetingId, start.lease);
    if (!claimed.ok) return;
    if (start.kind === "give-up") return endInFailure(audio, start.lease, processingFailure("too-many-attempts"));
    const { household, members, lease } = start;

    const recording = uploadSlotOf(start.meeting);
    const check = checkAudio(await audioStore.readSlotFor(recording, start.readSlotExpiresAt));
    if (check.kind === "fail") return endInFailure(audio, lease, check.failure);

    const transcriptAndAnalysis = await transcribeAndAnalyze(recording, check.audio, household, members);
    if (!transcriptAndAnalysis.ok) {
      return endInFailure(audio, lease, processingFailure(transcriptAndAnalysis.error));
    }
    await finishWithSummary(audio, start, transcriptAndAnalysis.value);
  };

  return { processMeeting };
};

export type Processing = ReturnType<typeof makeProcessing>;
