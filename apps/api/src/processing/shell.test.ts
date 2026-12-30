import { err, MAX_AUDIO_BYTES, UploadSlotView, type MeetingAnalysis, type MeetingId } from "@lovekeep/shared";
import type { UploadSlot } from "../audio/ports";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholds } from "../households/shell";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { MAX_PROCESSING_ATTEMPTS, processingLease } from "../meetings/core";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeFakeSummariesRepository } from "../summaries/fake-summaries-repository";
import { makeSummariesHouseholdData } from "../summaries/shell";
import { householdAccessOnFakes } from "../testing/household-access";
import { alexAndSam, alexId, alexIdentity as alex, samId } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { recording } from "../testing/recording";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeFakeMeetingAnalyzer } from "./fake-meeting-analyzer";
import { summaryReadyNotification } from "./core";
import { makeFakeTranscriber } from "./fake-transcriber";
import type { Transcriber } from "./ports";
import { makeProcessing } from "./shell";

const now = new Date("2026-11-20T18:00:00.000Z");
const lease = processingLease(now);

const transcript = {
  segments: [
    { speaker: "Speaker 1", text: "Let's go to Asheville in the spring." },
    { speaker: "Speaker 2", text: "Yes, and I'll ask about daycare hours." },
  ],
};

const analysis: MeetingAnalysis = {
  decisions: [{ text: "Visit Asheville in the spring" }],
  actionItems: [{ text: "Ask about daycare hours", owner: { kind: "member", memberId: samId }, dueOn: "2026-12-04" }],
  memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
};

const afterPendingFakeCallsSettle = () => new Promise((resolve) => setImmediate(resolve));

const setUp = (options: { readonly wrapTranscriber?: (transcriber: Transcriber) => Transcriber } = {}) => {
  const clock = makeFakeClock(now);
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
  const meetingsRepository = makeFakeMeetingsRepository();
  const summariesRepository = makeFakeSummariesRepository({ meetingsRepository });
  const audioStore = makeFakeAudioStore(clock);
  const transcriber = makeFakeTranscriber(audioStore.readThrough);
  const meetingAnalyzer = makeFakeMeetingAnalyzer();
  transcriber.answers(alexAndSam.language, transcript);
  meetingAnalyzer.answers(alexAndSam.language, analysis);
  const idGenerator = makeFakeIdGenerator();
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore,
    workQueue: makeIdleWorkQueue(),
    entitlementProvider: makeFakeEntitlementProvider(),
    idGenerator,
    clock,
  });
  const households = makeHouseholds({
    householdsRepository,
    ...householdAccessOnFakes(householdsRepository),
    meetingsRepository,
    idGenerator,
    clock,
    dataOwners: [makeSummariesHouseholdData({ summariesRepository }), meetings.householdData],
    timeZoneFollowers: [],
  });
  const pushNotifier = makeFakePushNotifier({ clock });
  const reminders = makeReminders({ remindersRepository: makeFakeRemindersRepository(), pushNotifier, idGenerator, clock });
  const processing = makeProcessing({
    householdsRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    transcriber: options.wrapTranscriber ? options.wrapTranscriber(transcriber) : transcriber,
    meetingAnalyzer,
    reminders,
    idGenerator,
    clock,
  });

  const recordedMeeting = async () => {
    const started = await meetings.startUnscheduledMeetingFor(alex);
    if (!started.ok) throw new Error(started.error);
    const meetingId = started.value.meeting.id;
    await meetings.recordConsentFor(alex, meetingId);
    const slot = await meetings.requestUploadSlotFor(alex, meetingId);
    if (!slot.ok) throw new Error(slot.error);
    audioStore.receive(UploadSlotView.parse(slot.value), recording);
    return meetingId;
  };
  const uploadedMeeting = async () => {
    const meetingId = await recordedMeeting();
    const confirmed = await meetings.confirmUploadFor(alex, meetingId);
    if (!confirmed.ok) throw new Error(confirmed.error);
    return meetingId;
  };
  const process = (meetingId: MeetingId) => processing.processMeeting(processMeetingJob(alexAndSam.id, meetingId));
  const meetingOf = (meetingId: MeetingId) => meetingsRepository.find(alexAndSam.id, meetingId);
  const summaryOf = (meetingId: MeetingId) => summariesRepository.find(alexAndSam.id, meetingId);
  const audioOf = (meetingId: MeetingId) => audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId });
  const meetingKeeping = async (receive: (slot: UploadSlot) => void) => {
    const audio = { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 3 };
    receive(await audioStore.uploadSlotFor(audio, new Date(now.getTime() + 60_000)));
    await audioStore.keep(audio);
    await meetingsRepository.add({ id: firstMeetingId, householdId: alexAndSam.id, status: "uploaded", startedAt: now, uploadSlotNumber: 3 });
    return firstMeetingId;
  };

  const inboxesAfterDispatch = async () => {
    await reminders.dispatchDue();
    return { alex: pushNotifier.inboxOf(alexId), sam: pushNotifier.inboxOf(samId) };
  };

  return {
    process,
    meetings,
    clock,
    inboxesAfterDispatch,
    uploadedMeeting,
    recordedMeeting,
    meetingKeeping,
    meetingOf,
    summaryOf,
    audioOf,
    audioStore,
    households,
    householdsRepository,
    meetingsRepository,
    transcriber,
    meetingAnalyzer,
  };
};

describe("processMeeting", () => {
  it("transcribes and analyzes an uploaded Meeting in the Household's language, and saves its Summary and Transcript", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();

    await test.process(meetingId);

    expect(await test.summaryOf(meetingId)).toEqual({
      householdId: alexAndSam.id,
      meetingId,
      summarizedAt: now,
      transcript,
      decisions: [{ id: expect.any(String), text: "Visit Asheville in the spring" }],
      actionItems: [
        {
          id: expect.any(String),
          text: "Ask about daycare hours",
          owner: { kind: "member", memberId: samId },
          dueOn: "2026-12-04",
        },
      ],
      memories: [{ id: expect.any(String), text: "Wants to visit Asheville", kind: "intention" }],
    });
    expect((await test.meetingOf(meetingId))?.status).toBe("summarized");
  });

  it("deletes the audio once the Summary is saved", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();

    await test.process(meetingId);

    expect(await test.audioOf(meetingId)).toBeUndefined();
  });

  it("gives the same result when run twice, without transcribing again", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.process(meetingId);
    const first = { meeting: await test.meetingOf(meetingId), summary: await test.summaryOf(meetingId) };
    test.transcriber.fails();

    await test.process(meetingId);

    expect({ meeting: await test.meetingOf(meetingId), summary: await test.summaryOf(meetingId) }).toEqual(first);
  });

  it("does nothing for a Meeting another run is already processing", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, lease);

    await test.process(meetingId);

    expect((await test.meetingOf(meetingId))?.status).toBe("processing");
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.audioOf(meetingId)).toEqual(recording);
  });

  it("does nothing for a Meeting whose upload isn't confirmed", async () => {
    const test = setUp();
    const meetingId = await test.recordedMeeting();

    await test.process(meetingId);

    expect((await test.meetingOf(meetingId))?.status).toBe("in-progress");
    expect(await test.summaryOf(meetingId)).toBeUndefined();
  });

  it.each([
    ["transcription", "transcription-failed", (test: ReturnType<typeof setUp>) => test.transcriber.fails()],
    ["analysis", "analysis-failed", (test: ReturnType<typeof setUp>) => test.meetingAnalyzer.fails()],
  ] as const)("fails the Meeting when %s fails, saving nothing and keeping the audio", async (_, reason, failing) => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    failing(test);

    await test.process(meetingId);

    expect(await test.meetingOf(meetingId)).toMatchObject({ status: "failed", failureReason: reason });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.audioOf(meetingId)).toEqual(recording);
  });

  it("summarizes a failed Meeting once it's retried, deleting the audio it kept and leaving no failure reason", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    test.transcriber.fails();
    await test.process(meetingId);
    const keptAfterFailing = await test.audioOf(meetingId);
    test.transcriber.recovers();

    const retried = await test.meetings.retryProcessingFor(alex, meetingId);
    await test.process(meetingId);

    expect(keptAfterFailing).toEqual(recording);
    expect(retried.ok).toBe(true);
    expect(await test.meetingOf(meetingId)).toEqual(expect.objectContaining({ status: "summarized" }));
    expect(await test.meetingOf(meetingId)).not.toHaveProperty("failureReason");
    expect(await test.summaryOf(meetingId)).toBeDefined();
    expect(await test.audioOf(meetingId)).toBeUndefined();
  });

  it("transcribes once when two deliveries of one job arrive at the same time", async () => {
    let paidTranscriptionCalls = 0;
    // A mock: a skipped run changes no state, so only the number of paid calls shows the second run did nothing.
    const test = setUp({
      wrapTranscriber: (transcriber) => ({
        transcribe: (request) => {
          paidTranscriptionCalls += 1;
          return transcriber.transcribe(request);
        },
      }),
    });
    const meetingId = await test.uploadedMeeting();

    await Promise.all([test.process(meetingId), test.process(meetingId)]);

    expect(paidTranscriptionCalls).toBe(1);
    expect((await test.meetingOf(meetingId))?.status).toBe("summarized");
  });

  it("processes a Meeting left processing by a run that stopped, once that run's lease has run out", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, lease);
    test.clock.set(lease.until);

    await test.process(meetingId);

    expect((await test.meetingOf(meetingId))?.status).toBe("summarized");
    expect(await test.summaryOf(meetingId)).toBeDefined();
    expect(await test.audioOf(meetingId)).toBeUndefined();
  });

  it("deletes the audio a run left behind after it summarized the Meeting", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, lease);
    await test.meetingsRepository.endProcessing(alexAndSam.id, meetingId, lease, { status: "summarized" });

    await test.process(meetingId);

    expect(await test.audioOf(meetingId)).toBeUndefined();
  });

  it("leaves a Meeting a later run failed as it is when an earlier run outlives its lease, storing no Summary, keeping the audio and sending no push", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    const releaseAnalysis = test.meetingAnalyzer.holdAnalyses();
    const outlivingItsLease = test.process(meetingId);
    await afterPendingFakeCallsSettle();
    test.clock.set(lease.until);
    test.transcriber.fails();
    await test.process(meetingId);

    releaseAnalysis();
    await outlivingItsLease;

    expect(await test.meetingOf(meetingId)).toMatchObject({ status: "failed", failureReason: "transcription-failed" });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.audioOf(meetingId)).toEqual(recording);
    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [], sam: [] });
  });

  it("gives up on a Meeting processing was attempted for as many times as it may be, failing it with its audio kept", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    let attempt = lease;
    for (let claims = 0; claims < MAX_PROCESSING_ATTEMPTS; claims += 1) {
      await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, attempt);
      attempt = processingLease(attempt.until);
    }
    test.clock.set(attempt.now);

    await test.process(meetingId);

    expect(await test.meetingOf(meetingId)).toMatchObject({ status: "failed", failureReason: "too-many-attempts" });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.audioOf(meetingId)).toEqual(recording);
  });

  it("transcribes the recording stored in the Meeting's upload slot, by its name", async () => {
    const test = setUp({
      wrapTranscriber: (transcriber) => ({
        transcribe: async (request) => {
          const { householdId, meetingId, slotNumber } = request.recording;
          const isStoredRecording = householdId === alexAndSam.id && meetingId === firstMeetingId && slotNumber === 3;
          return isStoredRecording ? transcriber.transcribe(request) : err("transcription-failed");
        },
      }),
    });
    const meetingId = await test.meetingKeeping((slot) => test.audioStore.receive(slot, recording));

    await test.process(meetingId);

    expect(await test.summaryOf(meetingId)).toMatchObject({ transcript });
  });

  it("fails the Meeting when its audio is gone", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.audioStore.delete({ householdId: alexAndSam.id, meetingId });

    await test.process(meetingId);

    expect(await test.meetingOf(meetingId)).toMatchObject({ status: "failed", failureReason: "audio-missing" });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
  });

  it.each([
    ["is empty", "audio-empty", 0],
    ["is over the size cap", "audio-too-large", MAX_AUDIO_BYTES + 1],
  ] as const)("fails the Meeting when the audio kept %s, deleting it and saving no Summary", async (_, reason, size) => {
    const test = setUp();
    const meetingId = await test.meetingKeeping((slot) => test.audioStore.receiveOfSize(slot, size));

    await test.process(meetingId);

    expect(await test.meetingOf(meetingId)).toMatchObject({ status: "failed", failureReason: reason });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.audioOf(meetingId)).toBeUndefined();
  });
});

describe("the summary-ready push", () => {
  const summaryReady = (meetingId: MeetingId) => summaryReadyNotification(alexAndSam.language, meetingId);
  const placeAndErrandNamedInTheMeeting = ["Asheville", "daycare"];

  it("reaches both Members once the Summary is saved", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();

    await test.process(meetingId);

    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [summaryReady(meetingId)], sam: [summaryReady(meetingId)] });
  });

  it("carries none of the Summary's content", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();

    await test.process(meetingId);

    const inboxes = await test.inboxesAfterDispatch();
    expect(inboxes).toEqual({ alex: [summaryReady(meetingId)], sam: [summaryReady(meetingId)] });
    const summaryTexts = [...analysis.decisions, ...analysis.actionItems, ...analysis.memories].map(({ text }) => text);
    const transcriptTexts = transcript.segments.map(({ text }) => text);
    const pushedText = [...inboxes.alex, ...inboxes.sam].map(({ title, body }) => `${title} ${body}`).join(" ");
    expect(
      [...summaryTexts, ...transcriptTexts, ...placeAndErrandNamedInTheMeeting].filter((text) => pushedText.includes(text)),
    ).toEqual([]);
  });

  it("is sent once when the Meeting is processed twice", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.process(meetingId);
    await test.inboxesAfterDispatch();

    await test.process(meetingId);

    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [summaryReady(meetingId)], sam: [summaryReady(meetingId)] });
  });

  it("isn't sent, and no Summary is kept, for a Household deleted while its Meeting was processing", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    const releaseAnalysis = test.meetingAnalyzer.holdAnalyses();
    const processed = test.process(meetingId);
    const deleted = await test.households.deleteHouseholdFor(alex);

    releaseAnalysis();
    await processed;

    expect(deleted).toEqual({ ok: true, value: undefined });
    expect(await test.summaryOf(meetingId)).toBeUndefined();
    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [], sam: [] });
  });

  it("isn't sent for a Household whose record is gone once its Meeting is summarized", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    const releaseAnalysis = test.meetingAnalyzer.holdAnalyses();
    const processed = test.process(meetingId);
    await test.householdsRepository.deleteHousehold(alexAndSam.id);

    releaseAnalysis();
    await processed;

    expect((await test.meetingOf(meetingId))?.status).toBe("summarized");
    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [], sam: [] });
  });

  it("isn't sent when processing fails", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    test.transcriber.fails();

    await test.process(meetingId);

    expect(await test.inboxesAfterDispatch()).toEqual({ alex: [], sam: [] });
  });
});
