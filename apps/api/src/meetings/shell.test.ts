import { MAX_AUDIO_BYTES, MAX_MEETINGS_PER_DAY, MeetingId, PAST_MEETINGS_PAGE_SIZE, type PhoneId, type ProcessingFailureReason, type UploadSlotRequest } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore, type FakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { processMeetingJob, storeUploaded } from "../testing/meetings";
import { alexsPhoneId as phone, alexsTabletId as tablet } from "../testing/phones";
import { recording } from "../testing/recording";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexIdentity as alex, jordanAndRiley, jordanIdentity as jordan } from "../testing/households";
import { makeFakeWorkQueue, makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import type { Job } from "../work-queue/job";
import { MAX_PROCESSING_ATTEMPTS, processingLease } from "./core";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { describeOverlappingUploads } from "./overlapping-uploads.shared-suite";
import type { MeetingsRepository } from "./ports";
import { makeMeetings, type Meetings } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");
const lease = processingLease(now);

const setUp = (households: readonly Household[] = [alexAndSam]) => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const clock = makeFakeClock(now);
  const audioStore = makeFakeAudioStore(clock);
  const ranJobs: Job[] = [];
  const workQueue = makeFakeWorkQueue(async (job) => {
    ranJobs.push(job);
  });
  const entitlementProvider = makeFakeEntitlementProvider();
  for (const household of households) entitlementProvider.subscribe(household.id);
  const idGenerator = makeFakeIdGenerator();
  const meetings = makeMeetings({
    householdsRepository: makeFakeHouseholdsRepository(households),
    meetingsRepository,
    audioStore,
    workQueue,
    entitlementProvider,
    idGenerator,
    clock,
  });
  return { meetings, meetingsRepository, audioStore, idGenerator, clock, ranJobs, workQueue, entitlementProvider };
};

const racingMeetings = (
  { meetingsRepository, audioStore, idGenerator, clock, workQueue, entitlementProvider }: ReturnType<typeof setUp>,
  races: Partial<MeetingsRepository>,
) =>
  makeMeetings({
    householdsRepository: makeFakeHouseholdsRepository([alexAndSam]),
    meetingsRepository: { ...meetingsRepository, ...races },
    audioStore,
    workQueue,
    entitlementProvider,
    idGenerator,
    clock,
  });

const processAlexAndSamsMeeting = (meetingId: MeetingId) => processMeetingJob(alexAndSam.id, meetingId);

describe("startUnscheduledMeetingFor", () => {
  it("starts a Meeting now, with no schedule needed", async () => {
    const { meetings } = setUp();

    const started = await meetings.startUnscheduledMeetingFor(alex);

    expect(started).toEqual({
      ok: true,
      value: {
        meeting: {
          id: expect.any(String),
          status: "in-progress",
          startedAt: "2026-11-20T17:00:00.000Z",
          consent: null,
          failureReason: null,
          heldOn: { kind: "this-phone" },
          uploadSlotNumber: 0,
        },
        joined: false,
      },
    });
  });

  it("joins the Meeting already in progress rather than starting another", async () => {
    const { meetings, meetingsRepository } = setUp();
    const first = await meetings.startUnscheduledMeetingFor(alex);

    const second = await meetings.startUnscheduledMeetingFor(alex);

    expect(second.ok && second.value.joined).toBe(true);
    expect(second.ok && second.value.meeting).toEqual(first.ok && first.value.meeting);
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("lands two phones starting at once in the same Meeting", async () => {
    const { meetings, meetingsRepository } = setUp();

    const [one, other] = await Promise.all([
      meetings.startUnscheduledMeetingFor(alex),
      meetings.startUnscheduledMeetingFor(alex),
    ]);

    expect(one.ok && one.value.meeting.id).toBe(other.ok && other.value.meeting.id);
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.startUnscheduledMeetingFor(alex)).toEqual({ ok: false, error: "household-not-set-up" });
  });

  it("refuses a start that lost a race to a Meeting uploaded meanwhile as the day's sixth, rather than failing", async () => {
    const test = setUp();
    const { meetings, meetingsRepository, audioStore, clock } = test;
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY - 1, { meetings, audioStore, clock });
    const otherPhones = { id: MeetingId.parse(randomUUID()), householdId: alexAndSam.id, status: "in-progress", startedAt: clock.now() } as const;
    const racing = racingMeetings(test, {
      add: async (meeting) => {
        await meetingsRepository.add(otherPhones);
        const added = await meetingsRepository.add(meeting);
        await meetings.recordConsentFor(alex, otherPhones.id);
        await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: otherPhones.id });
        return added;
      },
    });

    expect(await racing.startUnscheduledMeetingFor(alex)).toEqual({ ok: false, error: "too-many-meetings-today" });
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(MAX_MEETINGS_PER_DAY);
  });

  it.each([
    { read: "looked for one in progress", racedRead: "inProgressFor" },
    { read: "counted the day's Meetings", racedRead: "countTowardsTheDailyLimit" },
  ] as const)(
    "joins the day's fifth Meeting when another phone starts it right after this start $read",
    async ({ racedRead }) => {
      const test = setUp();
      const { meetings, meetingsRepository, audioStore, clock } = test;
      await holdUploadedMeetings(MAX_MEETINGS_PER_DAY - 1, { meetings, audioStore, clock });
      const otherPhones = { id: MeetingId.parse(randomUUID()), householdId: alexAndSam.id, status: "in-progress", startedAt: clock.now() } as const;
      let otherPhoneHasStarted = false;
      const thenTheOtherPhoneStarts = async <Seen>(read: Promise<Seen>): Promise<Seen> => {
        const seen = await read;
        if (!otherPhoneHasStarted) {
          otherPhoneHasStarted = true;
          await meetingsRepository.add(otherPhones);
        }
        return seen;
      };
      const racedReads: Pick<MeetingsRepository, typeof racedRead> = {
        inProgressFor: (householdId) => thenTheOtherPhoneStarts(meetingsRepository.inProgressFor(householdId)),
        countTowardsTheDailyLimit: (householdId, window) =>
          thenTheOtherPhoneStarts(meetingsRepository.countTowardsTheDailyLimit(householdId, window)),
      };
      const racing = racingMeetings(test, { [racedRead]: racedReads[racedRead] });

      const started = await racing.startUnscheduledMeetingFor(alex);

      expect(started).toEqual({ ok: true, value: { meeting: expect.objectContaining({ id: otherPhones.id }), joined: true } });
      expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(MAX_MEETINGS_PER_DAY);
    },
  );

  it("refuses a sixth Meeting in a day, starting none, and starts one once a day has passed", async () => {
    const { meetings, meetingsRepository, audioStore, clock } = setUp();
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY, { meetings, audioStore, clock });

    expect(await meetings.startUnscheduledMeetingFor(alex)).toEqual({ ok: false, error: "too-many-meetings-today" });
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(MAX_MEETINGS_PER_DAY);
    clock.set(new Date(now.getTime() + 24 * 60 * 60_000 + 60_000));
    expect((await meetings.startUnscheduledMeetingFor(alex)).ok).toBe(true);
  });

  it("doesn't count Meetings nobody agreed to record: after five of those, five more can be agreed and uploaded, and no sixth", async () => {
    const { meetings, meetingsRepository, audioStore, clock } = setUp();
    for (let ended = 0; ended < MAX_MEETINGS_PER_DAY; ended += 1) {
      await meetings.endMeetingFor(alex, await startedMeetingId(meetings, alex));
    }
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY, { meetings, audioStore, clock });

    const stored = await meetingsRepository.allFor(alexAndSam.id);
    expect(stored.filter(({ status }) => status === "uploaded")).toHaveLength(MAX_MEETINGS_PER_DAY);
    expect(await meetings.startUnscheduledMeetingFor(alex)).toEqual({ ok: false, error: "too-many-meetings-today" });
  });

  it("still joins the fifth Meeting while it's in progress", async () => {
    const { meetings, audioStore, clock } = setUp();
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY - 1, { meetings, audioStore, clock });
    await consentedMeetingId(meetings, alex);

    const joined = await meetings.startUnscheduledMeetingFor(alex);

    expect(joined.ok && joined.value.joined).toBe(true);
  });
});

const holdUploadedMeetings = async (
  count: number,
  { meetings, audioStore, clock }: { meetings: Meetings; audioStore: FakeAudioStore; clock: ReturnType<typeof makeFakeClock> },
) => {
  for (let held = 0; held < count; held += 1) {
    clock.set(new Date(now.getTime() + held * 30 * 60_000));
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    await meetings.confirmUploadFor(alex, meetingId);
  }
};

const [alexMember, samMember] = alexAndSam.members;
const consentTime = new Date("2026-11-20T17:02:00Z");

const startedMeetingId = async (meetings: Meetings, identity: Identity) => {
  const started = await meetings.startUnscheduledMeetingFor(identity);
  if (!started.ok) throw new Error(started.error);
  return started.value.meeting.id;
};

describe("recordConsentFor", () => {
  it("stores Consent on the Meeting, naming every Member, with the caller as Recording Member", async () => {
    const { meetings, meetingsRepository, clock } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    clock.set(consentTime);

    const recorded = await meetings.recordConsentFor(alex, meetingId);

    const members = [
      { id: alexMember.id, name: "Alex" },
      { id: samMember.id, name: "Sam" },
    ];
    expect(recorded).toEqual({
      ok: true,
      value: expect.objectContaining({
        id: meetingId,
        consent: { givenAt: "2026-11-20T17:02:00.000Z", recordingMemberId: alexMember.id, members },
      }),
    });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.consent).toEqual({
      givenAt: consentTime,
      recordingMemberId: alexMember.id,
      members,
    });
  });

  it("keeps the first Consent when it's given again", async () => {
    const { meetings, meetingsRepository, clock } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    clock.set(consentTime);
    const first = await meetings.recordConsentFor(alex, meetingId);
    clock.set(new Date("2026-11-20T17:04:00Z"));

    const again = await meetings.recordConsentFor(alex, meetingId);

    expect(again).toEqual(first);
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.consent?.givenAt).toEqual(consentTime);
  });

  it("gives both API instances the first Consent stored when they confirm at once", async () => {
    const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
    const meetingsRepository = makeFakeMeetingsRepository();
    const instanceAt = (time: Date) =>
      makeMeetings({
        householdsRepository,
        meetingsRepository,
        audioStore: makeFakeAudioStore(makeFakeClock(time)),
        workQueue: makeIdleWorkQueue(),
        entitlementProvider: makeFakeEntitlementProvider(),
        idGenerator: makeFakeIdGenerator(),
        clock: makeFakeClock(time),
      });
    const first = instanceAt(consentTime);
    const second = instanceAt(new Date("2026-11-20T17:03:00Z"));
    const meetingId = await startedMeetingId(first, alex);

    const [one, other] = await Promise.all([
      first.recordConsentFor(alex, meetingId),
      second.recordConsentFor(alex, meetingId),
    ]);

    expect(other).toEqual(one);
    expect(one.ok && one.value.consent?.givenAt).toBe("2026-11-20T17:02:00.000Z");
  });

  it("refuses Consent for a Meeting that's no longer in progress, and leaves it without one", async () => {
    const { meetings, meetingsRepository } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: meetingId });

    expect(await meetings.recordConsentFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.consent).toBeUndefined();
  });

  it("refuses another Household's Meeting as not found, and leaves it without Consent", async () => {
    const { meetings, meetingsRepository } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await startedMeetingId(meetings, jordan);

    expect(await meetings.recordConsentFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
    expect((await meetingsRepository.find(jordanAndRiley.id, jordansMeetingId))?.consent).toBeUndefined();
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.recordConsentFor(alex, MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"))).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

const sam: Identity = { provider: "google", subject: "google-sam" };
const alexAndLinkedSam: Household = {
  ...alexAndSam,
  members: [alexMember, { ...samMember, identity: sam }],
};

const consentedMeetingId = async (meetings: Meetings, identity: Identity) => {
  const meetingId = await startedMeetingId(meetings, identity);
  const consented = await meetings.recordConsentFor(identity, meetingId);
  if (!consented.ok) throw new Error(consented.error);
  return meetingId;
};

const slotFollowing = async (meetings: Meetings, meetingId: MeetingId, request: UploadSlotRequest) => {
  const slot = await meetings.requestUploadSlotFor(alex, meetingId, phone, request);
  if (!slot.ok) throw new Error(slot.error);
  return slot.value;
};

const uploadAudio = async (meetings: Meetings, audioStore: FakeAudioStore, meetingId: MeetingId) => {
  const slot = await meetings.requestUploadSlotFor(alex, meetingId);
  if (!slot.ok) throw new Error(slot.error);
  audioStore.receive(slot.value, recording);
};

const uploadedMeetingId = async (meetings: Meetings, audioStore: FakeAudioStore) => {
  const meetingId = await consentedMeetingId(meetings, alex);
  await uploadAudio(meetings, audioStore, meetingId);
  return meetingId;
};

describe("requestUploadSlotFor", () => {
  it("hands the Recording Member a fifteen-minute slot that puts the audio in the Audio store", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);

    const slot = await meetings.requestUploadSlotFor(alex, meetingId);
    if (!slot.ok) throw new Error(slot.error);

    expect(slot.value).toMatchObject({ method: "PUT", expiresAt: "2026-11-20T17:15:00.000Z" });
    expect(audioStore.receive(slot.value, recording)).toBe("stored");
    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })?.sizeBytes).toBe(recording.byteLength);
  });

  it("refuses a slot without Consent", async () => {
    const { meetings } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);

    expect(await meetings.requestUploadSlotFor(alex, meetingId)).toEqual({ ok: false, error: "consent-missing" });
  });

  it("refuses a slot to a Member other than the Recording Member", async () => {
    const { meetings } = setUp([alexAndLinkedSam]);
    const meetingId = await consentedMeetingId(meetings, alex);

    expect(await meetings.requestUploadSlotFor(sam, meetingId)).toEqual({ ok: false, error: "not-recording-member" });
  });

  it("refuses another Household's Meeting as not found", async () => {
    const { meetings } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await consentedMeetingId(meetings, jordan);

    expect(await meetings.requestUploadSlotFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
  });

  it("still refuses a slot for a Meeting beyond the day's five, however it came to be stored", async () => {
    const { meetings, meetingsRepository, audioStore, clock } = setUp();
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY, { meetings, audioStore, clock });
    const sixth = MeetingId.parse(randomUUID());
    await meetingsRepository.add({ id: sixth, householdId: alexAndSam.id, status: "in-progress", startedAt: clock.now() });
    await meetings.recordConsentFor(alex, sixth);

    expect(await meetings.requestUploadSlotFor(alex, sixth)).toEqual({ ok: false, error: "too-many-meetings-today" });
    clock.set(new Date(now.getTime() + 24 * 60 * 60_000 + 60_000));
    expect((await meetings.requestUploadSlotFor(alex, sixth)).ok).toBe(true);
  });

  it("keeps taking the fifth Meeting's recording, and refuses the sixth before it's recorded, when the fifth was agreed as the sixth started", async () => {
    const test = setUp();
    const { meetings, meetingsRepository, audioStore, clock } = test;
    await holdUploadedMeetings(MAX_MEETINGS_PER_DAY - 1, { meetings, audioStore, clock });
    const fifth = await startedMeetingId(meetings, alex);
    clock.set(new Date(clock.now().getTime() + 60_000));
    const racing = racingMeetings(test, {
      countTowardsTheDailyLimit: async (householdId, window) => {
        const counted = await meetingsRepository.countTowardsTheDailyLimit(householdId, window);
        await meetings.recordConsentFor(alex, fifth);
        await meetings.endMeetingFor(alex, fifth);
        return counted;
      },
    });
    const sixth = await startedMeetingId(racing, alex);
    expect((await meetings.requestUploadSlotFor(alex, fifth)).ok).toBe(true);
    await meetings.recordConsentFor(alex, sixth);

    expect(await meetings.requestUploadSlotFor(alex, sixth)).toEqual({ ok: false, error: "too-many-meetings-today" });
    await uploadAudio(meetings, audioStore, fifth);
    expect(await meetings.confirmUploadFor(alex, fifth)).toMatchObject({ ok: true, value: { id: fifth, status: "uploaded" } });
  });

  it("hands a Household without a subscription a slot for its first Meeting", async () => {
    const { meetings, entitlementProvider } = setUp();
    entitlementProvider.lapse(alexAndSam.id);
    const meetingId = await consentedMeetingId(meetings, alex);

    expect((await meetings.requestUploadSlotFor(alex, meetingId)).ok).toBe(true);
  });

  it("refuses a slot without an Entitlement once the free Meeting is uploaded, and hands one out after subscribing", async () => {
    const { meetings, audioStore, entitlementProvider } = setUp();
    entitlementProvider.lapse(alexAndSam.id);
    await meetings.confirmUploadFor(alex, await uploadedMeetingId(meetings, audioStore));
    const secondId = await consentedMeetingId(meetings, alex);

    expect(await meetings.requestUploadSlotFor(alex, secondId)).toEqual({ ok: false, error: "no-entitlement" });
    entitlementProvider.subscribe(alexAndSam.id);
    expect((await meetings.requestUploadSlotFor(alex, secondId)).ok).toBe(true);
  });

  it("refuses a slot when the upload is confirmed just before the slot opens", async () => {
    const test = setUp();
    const { meetings, meetingsRepository, audioStore } = test;
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    const racing = racingMeetings(test, {
      changeUploadSlot: async (...change) => {
        await meetings.confirmUploadFor(alex, meetingId);
        return meetingsRepository.changeUploadSlot(...change);
      },
    });

    expect(await racing.requestUploadSlotFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
  });

  it("leaves the slot in use, its audio and its recording's name alone when an earlier request is handled late", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    const { slotNumber } = await slotFollowing(meetings, meetingId, { after: 0 });
    audioStore.receive(await slotFollowing(meetings, meetingId, { recording: slotNumber, after: slotNumber }), recording);

    expect(await meetings.requestUploadSlotFor(alex, meetingId, phone, { after: 0 })).toEqual({ ok: false, error: "upload-slot-changed" });
    expect(await meetings.requestUploadSlotFor(alex, meetingId, phone, { recording: slotNumber, after: slotNumber })).toEqual({
      ok: false,
      error: "upload-slot-changed",
    });

    expect(await meetings.confirmUploadFor(alex, meetingId, phone)).toMatchObject({ ok: true, value: { status: "uploaded" } });
    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId })).toEqual(recording);
  });

  it("still discards the recording in use after an earlier request is handled late", async () => {
    const { meetings } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    const { slotNumber } = await slotFollowing(meetings, meetingId, { after: 0 });

    await meetings.requestUploadSlotFor(alex, meetingId, phone, { after: 0 });

    expect(await meetings.discardRecordingFor(alex, meetingId, slotNumber, phone)).toMatchObject({
      ok: true,
      value: { status: "ended" },
    });
  });

  it("refuses a slot once the Meeting is uploaded", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    await meetings.confirmUploadFor(alex, meetingId);

    expect(await meetings.requestUploadSlotFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
  });
});

describe("confirmUploadFor", () => {
  it("marks the Meeting uploaded once its audio is in the Audio store, and lets the next Meeting start", async () => {
    const { meetings, meetingsRepository, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    const confirmed = await meetings.confirmUploadFor(alex, meetingId);

    expect(confirmed).toEqual({ ok: true, value: expect.objectContaining({ id: meetingId, status: "uploaded" }) });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("uploaded");
    expect(await meetingsRepository.inProgressFor(alexAndSam.id)).toBeUndefined();
  });

  it("keeps the confirmed audio, which no slot handed out before the confirm can change", async () => {
    const { meetings, meetingsRepository, audioStore } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    const earlier = await meetings.requestUploadSlotFor(alex, meetingId);
    if (!earlier.ok) throw new Error(earlier.error);
    await uploadAudio(meetings, audioStore, meetingId);
    await meetings.confirmUploadFor(alex, meetingId);

    audioStore.receive(earlier.value, new Uint8Array([0x00]));

    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId })).toEqual(recording);
  });

  it("keeps the confirmed audio when a slot is asked for during the confirm", async () => {
    const { meetings, meetingsRepository, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    const [confirmed, racing] = await Promise.all([
      meetings.confirmUploadFor(alex, meetingId),
      meetings.requestUploadSlotFor(alex, meetingId),
    ]);
    if (racing.ok) audioStore.receive(racing.value, new Uint8Array([0x00]));

    if (confirmed.ok) expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId })).toEqual(recording);
    else expect(confirmed).toEqual({ ok: false, error: "audio-not-uploaded" });
  });

  it("clears what earlier slots stored once the Household's next slot is handed out", async () => {
    const { meetings, audioStore } = setUp();
    const first = await consentedMeetingId(meetings, alex);
    const earlier = await meetings.requestUploadSlotFor(alex, first);
    if (!earlier.ok) throw new Error(earlier.error);
    audioStore.receiveOfSize(earlier.value, MAX_AUDIO_BYTES + 1);
    await meetings.confirmUploadFor(alex, first);
    await uploadAudio(meetings, audioStore, first);
    await meetings.confirmUploadFor(alex, first);
    audioStore.receiveOfSize(earlier.value, MAX_AUDIO_BYTES + 1);
    const second = await consentedMeetingId(meetings, alex);

    await meetings.requestUploadSlotFor(alex, second);

    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId: first })).toBeUndefined();
    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: first })).toEqual(recording);
  });

  it("starts each new slot from no audio, so nothing an earlier slot stored is kept", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    await meetings.requestUploadSlotFor(alex, meetingId);

    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })).toBeUndefined();
  });

  it("refuses audio over the cap, and takes it out of the Audio store", async () => {
    const { meetings, meetingsRepository, audioStore } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    const slot = await meetings.requestUploadSlotFor(alex, meetingId);
    if (!slot.ok) throw new Error(slot.error);
    audioStore.receiveOfSize(slot.value, MAX_AUDIO_BYTES + 1);

    expect(await meetings.confirmUploadFor(alex, meetingId)).toEqual({ ok: false, error: "audio-too-large" });
    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })).toBeUndefined();
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("in-progress");
    expect(await meetings.endMeetingFor(alex, meetingId)).toMatchObject({ ok: true, value: { status: "ended" } });
  });

  it("refuses audio over the cap that replaces what the confirm measured, keeping none of it", async () => {
    const test = setUp();
    const { meetings, audioStore } = test;
    const meetingId = await consentedMeetingId(meetings, alex);
    const slot = await meetings.requestUploadSlotFor(alex, meetingId);
    if (!slot.ok) throw new Error(slot.error);
    audioStore.receive(slot.value, recording);
    const replacing = racingMeetings(
      {
        ...test,
        audioStore: {
          ...audioStore,
          keep: async (audio) => {
            audioStore.receiveOfSize(slot.value, MAX_AUDIO_BYTES + 1);
            return audioStore.keep(audio);
          },
        },
      },
      {},
    );

    expect(await replacing.confirmUploadFor(alex, meetingId)).toEqual({ ok: false, error: "audio-too-large" });
    expect(await audioStore.audioHeldFor(alexAndSam.id)).toMatchObject({ holdsKeptAudio: false });
    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })).toBeUndefined();
  });

  it("answers both of two confirms at once with the uploaded Meeting, and queues it for each", async () => {
    const { meetings, audioStore, ranJobs } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    const [one, other] = await Promise.all([
      meetings.confirmUploadFor(alex, meetingId),
      meetings.confirmUploadFor(alex, meetingId),
    ]);

    expect(one).toEqual({ ok: true, value: expect.objectContaining({ id: meetingId, status: "uploaded" }) });
    expect(other).toEqual(one);
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId), processAlexAndSamsMeeting(meetingId)]);
  });

  it("answers the same when the upload is confirmed again", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    const first = await meetings.confirmUploadFor(alex, meetingId);

    expect(await meetings.confirmUploadFor(alex, meetingId)).toEqual(first);
  });

  it("refuses while the Audio store has no audio for the Meeting, which stays in progress", async () => {
    const { meetings, meetingsRepository } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);

    expect(await meetings.confirmUploadFor(alex, meetingId)).toEqual({ ok: false, error: "audio-not-uploaded" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("in-progress");
  });

  it("refuses a Member other than the Recording Member", async () => {
    const { meetings, audioStore, meetingsRepository } = setUp([alexAndLinkedSam]);
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    expect(await meetings.confirmUploadFor(sam, meetingId)).toEqual({ ok: false, error: "not-recording-member" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("in-progress");
  });

  it("refuses another Household's Meeting as not found", async () => {
    const { meetings } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await consentedMeetingId(meetings, jordan);

    expect(await meetings.confirmUploadFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
  });
});

describe("two partners starting at once", () => {
  it("starts one Meeting, and tells the other partner it's on the first one's phone", async () => {
    const { meetings, meetingsRepository } = setUp([alexAndLinkedSam]);

    const answers = await Promise.all([meetings.startUnscheduledMeetingFor(alex), meetings.startUnscheduledMeetingFor(sam)]);

    expect(answers).toMatchObject([{ ok: true, value: { joined: false } }, { ok: false, error: "on-partners-phone" }]);
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });
});

describe("one Member signed in on two phones", () => {
  const refused = { ok: false, error: "not-recording-phone" };

  const recordingOnThePhone = async ({ meetings }: ReturnType<typeof setUp>) => {
    const started = await meetings.startUnscheduledMeetingFor(alex, phone);
    if (!started.ok) throw new Error(started.error);
    const meetingId = started.value.meeting.id;
    await meetings.recordConsentFor(alex, meetingId, phone);
    const slot = await meetings.requestUploadSlotFor(alex, meetingId, phone);
    if (!slot.ok) throw new Error(slot.error);
    return { meetingId, slot: slot.value };
  };

  it("can't lose the phone's recording to anything the tablet asks for", async () => {
    const test = setUp();
    const { meetings, audioStore } = test;
    const { meetingId, slot } = await recordingOnThePhone(test);
    audioStore.receive(slot, recording);

    expect(await meetings.requestUploadSlotFor(alex, meetingId, tablet)).toEqual(refused);
    expect(await meetings.confirmUploadFor(alex, meetingId, tablet)).toEqual(refused);
    expect(await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber, tablet)).toEqual(refused);

    expect(await meetings.confirmUploadFor(alex, meetingId, phone)).toMatchObject({ ok: true, value: { status: "uploaded" } });
  });

  it("tells only the phone holding the Meeting its slot's number, also after the Meeting has ended", async () => {
    const test = setUp([alexAndLinkedSam]);
    const { meetings, clock } = test;
    const { meetingId, slot } = await recordingOnThePhone(test);
    const numberSeenBy = async (identity: Identity, phoneId?: PhoneId) => {
      const seen = await meetings.meetingFor(identity, meetingId, phoneId);
      return seen.ok ? seen.value.uploadSlotNumber : seen;
    };

    expect(await numberSeenBy(alex, phone)).toBe(slot.slotNumber);
    expect(await numberSeenBy(alex, tablet)).toBeUndefined();
    expect(await numberSeenBy(sam)).toBeUndefined();
    clock.set(new Date(now.getTime() + 20 * 60_000));
    await meetings.endMeetingFor(sam, meetingId);
    expect(await numberSeenBy(alex, phone)).toBe(slot.slotNumber);
  });

  it("belongs to the phone that gave Consent when it was started without an id", async () => {
    const { meetings } = setUp();
    const started = await meetings.startUnscheduledMeetingFor(alex);
    if (!started.ok) throw new Error(started.error);
    const { id } = started.value.meeting;

    await meetings.recordConsentFor(alex, id, phone);

    expect(await meetings.requestUploadSlotFor(alex, id, tablet)).toEqual(refused);
    expect((await meetings.requestUploadSlotFor(alex, id, phone)).ok).toBe(true);
  });

  const agreedToWithoutAnId = async ({ meetings }: ReturnType<typeof setUp>) => {
    const started = await meetings.startUnscheduledMeetingFor(alex);
    if (!started.ok) throw new Error(started.error);
    const { id } = started.value.meeting;
    await meetings.recordConsentFor(alex, id);
    return id;
  };

  it("belongs to the phone whose id came with its first slot, when it was started and agreed to without one", async () => {
    const test = setUp();
    const { meetings } = test;
    const id = await agreedToWithoutAnId(test);

    expect((await meetings.requestUploadSlotFor(alex, id, phone)).ok).toBe(true);

    expect(await meetings.requestUploadSlotFor(alex, id, tablet)).toEqual(refused);
    expect(await meetings.confirmUploadFor(alex, id, tablet)).toEqual(refused);
    expect(await meetings.discardRecordingFor(alex, id, 1, tablet)).toEqual(refused);
  });

  it("still takes a recording begun without an id once the phone sends one, though the tablet pressed Start meanwhile", async () => {
    const test = setUp();
    const { meetings, audioStore } = test;
    const id = await agreedToWithoutAnId(test);
    const begun = await meetings.requestUploadSlotFor(alex, id);
    if (!begun.ok) throw new Error(begun.error);
    expect((await meetings.requestUploadSlotFor(alex, id, tablet)).ok).toBe(true);

    const slot = await meetings.requestUploadSlotFor(alex, id, phone, { recording: begun.value.slotNumber });

    if (!slot.ok) throw new Error(slot.error);
    audioStore.receive(slot.value, recording);
    expect(await meetings.confirmUploadFor(alex, id, phone)).toMatchObject({ ok: true, value: { status: "uploaded" } });
  });

  it("still takes the phone's recording, and only the phone's, after the tablet ended the Meeting", async () => {
    const test = setUp();
    const { meetings, clock } = test;
    const { meetingId } = await recordingOnThePhone(test);
    clock.set(new Date(now.getTime() + 20 * 60_000));

    expect(await meetings.endMeetingFor(alex, meetingId)).toMatchObject({ ok: true, value: { status: "ended" } });

    expect(await meetings.requestUploadSlotFor(alex, meetingId, tablet)).toEqual(refused);
    expect((await meetings.requestUploadSlotFor(alex, meetingId, phone)).ok).toBe(true);
  });

  it("is told on each which phone has the Meeting, and gets no phone's id, in an export either", async () => {
    const test = setUp();
    const { meetings } = test;
    const { meetingId } = await recordingOnThePhone(test);

    const [onThePhone, onTheTablet] = [await meetings.meetingFor(alex, meetingId, phone), await meetings.meetingFor(alex, meetingId, tablet)];

    expect(onThePhone).toMatchObject({ ok: true, value: { heldOn: { kind: "this-phone" } } });
    expect(onTheTablet).toMatchObject({ ok: true, value: { heldOn: { kind: "your-other-phone" } } });
    const exported = await meetings.householdData.exportHouseholdData(alexAndSam);
    expect(JSON.stringify([onThePhone, onTheTablet, exported])).not.toContain(phone);
  });
});

describe("a Meeting still in progress three hours after it started", () => {
  const threeHoursLater = new Date(now.getTime() + 3 * 60 * 60_000);

  it.each([
    { which: "without Consent", stuck: startedMeetingId },
    { which: "with Consent", stuck: consentedMeetingId },
  ])("has ended $which, so either phone can start another", async ({ stuck }) => {
    const { meetings, clock } = setUp([alexAndLinkedSam]);
    const stuckId = await stuck(meetings, alex);
    clock.set(threeHoursLater);

    const started = await meetings.startUnscheduledMeetingFor(sam);

    expect(started).toMatchObject({ ok: true, value: { joined: false, meeting: { status: "in-progress" } } });
    expect(await meetings.meetingFor(alex, stuckId)).toMatchObject({ ok: true, value: { status: "ended" } });
  });

  it("takes no Reveal from the partner, and stores none", async () => {
    const { meetings, meetingsRepository, clock } = setUp([alexAndLinkedSam]);
    const meetingId = await consentedMeetingId(meetings, alex);
    clock.set(threeHoursLater);

    expect(await meetings.revealPrivateTopicsFor(sam, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect((await meetingsRepository.latestRevealsFor(alexAndSam.id)).map(({ memberId }) => memberId)).not.toContain(alexAndLinkedSam.members[1]?.id);
  });

  it("has ended for whoever reads it, takes no Consent, and leaves past Meetings alone", async () => {
    const { meetings, meetingsRepository, clock } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    clock.set(threeHoursLater);

    expect(await meetings.recordConsentFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect(await meetings.requestUploadSlotFor(alex, meetingId)).toEqual({ ok: false, error: "consent-missing" });
    expect(await meetingsRepository.find(alexAndSam.id, meetingId)).toEqual({
      id: meetingId,
      householdId: alexAndSam.id,
      status: "ended",
      startedAt: now,
      startedOn: { memberId: alexAndSam.members[0]?.id },
    });
    expect(await meetings.pastMeetingsFor(alex)).toEqual({ ok: true, value: { meetings: [], nextBefore: null } });
  });

  it("stays in progress, and is joined, while its recording is being uploaded", async () => {
    const { meetings, clock } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    clock.set(new Date(threeHoursLater.getTime() - 60_000));
    await meetings.requestUploadSlotFor(alex, meetingId);
    clock.set(threeHoursLater);

    expect(await meetings.startUnscheduledMeetingFor(alex)).toMatchObject({
      ok: true,
      value: { joined: true, meeting: { id: meetingId, status: "in-progress" } },
    });
  });

  it("still takes a full-length recording, however late it arrives, and queues it", async () => {
    const { meetings, audioStore, clock, ranJobs } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    await meetings.requestUploadSlotFor(alex, meetingId);
    clock.set(new Date("2027-01-20T17:00:00Z"));
    expect(await meetings.meetingFor(alex, meetingId)).toMatchObject({ value: { status: "ended" } });

    await uploadAudio(meetings, audioStore, meetingId);

    expect(await meetings.confirmUploadFor(alex, meetingId)).toMatchObject({ ok: true, value: { status: "uploaded" } });
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("keeps its late recording and the newer Meeting's when both are uploaded before either is confirmed", async () => {
    const { meetings, meetingsRepository, audioStore, clock, ranJobs } = setUp();
    const late = await consentedMeetingId(meetings, alex);
    clock.set(threeHoursLater);
    const newer = await consentedMeetingId(meetings, alex);

    await uploadAudio(meetings, audioStore, late);
    expect((await meetingsRepository.inProgressFor(alexAndSam.id))?.id).toBe(newer);
    await uploadAudio(meetings, audioStore, newer);
    const confirmed = [await meetings.confirmUploadFor(alex, late), await meetings.confirmUploadFor(alex, newer)];

    expect(confirmed).toMatchObject([{ value: { id: late, status: "uploaded" } }, { value: { id: newer, status: "uploaded" } }]);
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(late), processAlexAndSamsMeeting(newer)]);
  });

  it("lets a start that lost to a Meeting ended meanwhile start one of its own", async () => {
    const test = setUp();
    const { meetingsRepository } = test;
    const otherPhones = { id: MeetingId.parse(randomUUID()), householdId: alexAndSam.id, status: "in-progress", startedAt: now } as const;
    let raced = false;
    const racing = racingMeetings(test, {
      add: async (meeting) => {
        if (raced) return meetingsRepository.add(meeting);
        raced = true;
        await meetingsRepository.add(otherPhones);
        const added = await meetingsRepository.add(meeting);
        await meetingsRepository.end(alexAndSam.id, otherPhones.id, now);
        return added;
      },
    });

    expect(await racing.startUnscheduledMeetingFor(alex)).toMatchObject({ ok: true, value: { joined: false } });
    expect((await meetingsRepository.allFor(alexAndSam.id)).map(({ status }) => status)).toEqual(["ended", "in-progress"]);
  });
});

describe("endMeetingFor", () => {
  const fifteenMinutesLater = new Date(now.getTime() + 15 * 60_000);

  it.each([
    { who: "the Member who started it", ending: alex },
    { who: "the other Member", ending: sam },
  ])("lets $who end a Meeting nobody recorded, after which either can start another", async ({ ending }) => {
    const { meetings, meetingsRepository } = setUp([alexAndLinkedSam]);
    const meetingId = await startedMeetingId(meetings, alex);

    expect(await meetings.endMeetingFor(ending, meetingId)).toMatchObject({ ok: true, value: { id: meetingId, status: "ended" } });

    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("ended");
    expect(await meetings.startUnscheduledMeetingFor(sam)).toMatchObject({ ok: true, value: { joined: false } });
  });

  it("answers both Members with the ended Meeting when they end it at once", async () => {
    const { meetings } = setUp([alexAndLinkedSam]);
    const meetingId = await startedMeetingId(meetings, alex);

    const [one, other] = await Promise.all([meetings.endMeetingFor(alex, meetingId), meetings.endMeetingFor(sam, meetingId)]);

    expect(one).toMatchObject({ ok: true, value: { status: "ended" } });
    expect(other).toEqual(one);
  });

  it("refuses while a recording may be under way, and ends the Meeting once its upload slot closes", async () => {
    const { meetings, meetingsRepository, clock } = setUp([alexAndLinkedSam]);
    const meetingId = await consentedMeetingId(meetings, alex);
    await meetings.requestUploadSlotFor(alex, meetingId);

    expect(await meetings.endMeetingFor(sam, meetingId)).toEqual({ ok: false, error: "recording-under-way" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("in-progress");
    clock.set(fifteenMinutesLater);
    expect((await meetings.endMeetingFor(sam, meetingId)).ok).toBe(true);
  });

  it("still takes the recording of a Meeting ended while it was being recorded", async () => {
    const { meetings, audioStore, clock, ranJobs } = setUp([alexAndLinkedSam]);
    const meetingId = await consentedMeetingId(meetings, alex);
    await meetings.requestUploadSlotFor(alex, meetingId);
    clock.set(fifteenMinutesLater);
    await meetings.endMeetingFor(sam, meetingId);

    await uploadAudio(meetings, audioStore, meetingId);

    expect(await meetings.confirmUploadFor(alex, meetingId)).toMatchObject({ ok: true, value: { status: "uploaded" } });
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  const recordingOnAlexsPhone = async ({ meetings }: ReturnType<typeof setUp>) => {
    const started = await meetings.startUnscheduledMeetingFor(alex, phone);
    if (!started.ok) throw new Error(started.error);
    const { id } = started.value.meeting;
    await meetings.recordConsentFor(alex, id, phone);
    return { id, slot: await slotFollowing(meetings, id, { after: 0 }) };
  };

  it("ends at once a Meeting whose phone says nobody records into its open slot, and takes neither the partner's nor another phone's word", async () => {
    const test = setUp([alexAndLinkedSam]);
    const { meetings } = test;
    const { id, slot } = await recordingOnAlexsPhone(test);
    const unused = { unusedSlotNumber: slot.slotNumber };
    const refused = { ok: false, error: "recording-under-way" };

    expect(await meetings.endMeetingFor(sam, id, phone, unused)).toEqual(refused);
    expect(await meetings.endMeetingFor(alex, id, tablet, unused)).toEqual(refused);

    expect(await meetings.endMeetingFor(alex, id, phone, unused)).toMatchObject({ ok: true, value: { status: "ended" } });
    expect(await meetings.startUnscheduledMeetingFor(sam)).toMatchObject({ ok: true, value: { joined: false } });
  });

  it.each(["before its audio arrives", "after its audio has arrived"])(
    "loses no recording when the phone wrongly says nobody is recording, %s",
    async (when) => {
      const test = setUp([alexAndLinkedSam]);
      const { meetings, audioStore } = test;
      const { id, slot } = await recordingOnAlexsPhone(test);
      const upload = await slotFollowing(meetings, id, { recording: slot.slotNumber, after: slot.slotNumber });
      const end = () => meetings.endMeetingFor(alex, id, phone, { unusedSlotNumber: upload.slotNumber });

      if (when === "before its audio arrives") expect((await end()).ok).toBe(true);
      audioStore.receive(upload, recording);
      if (when === "after its audio has arrived") expect((await end()).ok).toBe(true);

      expect(await meetings.confirmUploadFor(alex, id, phone)).toMatchObject({ ok: true, value: { status: "uploaded" } });
      expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: id })).toEqual(recording);
    },
  );

  it("refuses when the phone's next recording starts just before its word about the older slot would end the Meeting", async () => {
    const test = setUp();
    const { meetings, meetingsRepository } = test;
    const { id, slot } = await recordingOnAlexsPhone(test);
    const racing = racingMeetings(test, {
      end: async (...ending) => {
        await meetings.requestUploadSlotFor(alex, id, phone, { after: slot.slotNumber });
        return meetingsRepository.end(...ending);
      },
    });

    expect(await racing.endMeetingFor(alex, id, phone, { unusedSlotNumber: slot.slotNumber })).toEqual({ ok: false, error: "recording-under-way" });
  });

  it("refuses when a recording starts just before the Meeting would end", async () => {
    const test = setUp();
    const { meetings, meetingsRepository } = test;
    const meetingId = await consentedMeetingId(meetings, alex);
    const racing = racingMeetings(test, {
      end: async (...ending) => {
        await meetings.requestUploadSlotFor(alex, meetingId);
        return meetingsRepository.end(...ending);
      },
    });

    expect(await racing.endMeetingFor(alex, meetingId)).toEqual({ ok: false, error: "recording-under-way" });
  });

  it("answers with the Consent stored while the Meeting was being ended", async () => {
    const test = setUp();
    const { meetings, meetingsRepository } = test;
    const meetingId = await startedMeetingId(meetings, alex);
    const racing = racingMeetings(test, {
      end: async (...ending) => {
        await meetings.recordConsentFor(alex, meetingId);
        return meetingsRepository.end(...ending);
      },
    });

    expect(await racing.endMeetingFor(alex, meetingId)).toMatchObject({
      ok: true,
      value: { status: "ended", consent: { recordingMemberId: alexAndSam.members[0].id } },
    });
  });

  it("refuses a Meeting already uploaded, which stays uploaded", async () => {
    const { meetings, meetingsRepository, audioStore } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    await meetings.confirmUploadFor(alex, meetingId);

    expect(await meetings.endMeetingFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("uploaded");
  });

  it("refuses another Household's Meeting as not found, which stays in progress", async () => {
    const { meetings, meetingsRepository } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await startedMeetingId(meetings, jordan);

    expect(await meetings.endMeetingFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
    expect((await meetingsRepository.find(jordanAndRiley.id, jordansMeetingId))?.status).toBe("in-progress");
  });
});

describe("discardRecordingFor", () => {
  const recordedMeeting = async (test: ReturnType<typeof setUp>) => {
    const meetingId = await consentedMeetingId(test.meetings, alex);
    const slot = await test.meetings.requestUploadSlotFor(alex, meetingId);
    if (!slot.ok) throw new Error(slot.error);
    return { meetingId, slot: slot.value };
  };

  it("ends the Meeting at once though its slot is open, deletes its audio, and lets the other Member start another", async () => {
    const test = setUp([alexAndLinkedSam]);
    const { meetings, audioStore } = test;
    const { meetingId, slot } = await recordedMeeting(test);
    audioStore.receive(slot, recording);

    expect(await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber)).toMatchObject({ ok: true, value: { status: "ended" } });

    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })).toBeUndefined();
    expect(await meetings.startUnscheduledMeetingFor(sam)).toMatchObject({ ok: true, value: { joined: false } });
  });

  it("takes no recording afterwards, late or not, unlike a Meeting ended by hand", async () => {
    const test = setUp();
    const { meetings, clock } = test;
    const { meetingId, slot } = await recordedMeeting(test);
    clock.set(new Date(now.getTime() + 3 * 60 * 60_000));
    await meetings.endMeetingFor(alex, meetingId);
    expect((await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber)).ok).toBe(true);

    expect(await meetings.requestUploadSlotFor(alex, meetingId)).toEqual({ ok: false, error: "recording-discarded" });
    expect(await meetings.confirmUploadFor(alex, meetingId)).toEqual({ ok: false, error: "recording-discarded" });
  });

  it("deletes the audio when asked again after the first delete failed, and answers the same", async () => {
    const test = setUp();
    const { meetings, audioStore } = test;
    const { meetingId, slot } = await recordedMeeting(test);
    audioStore.receive(slot, recording);
    const failing = makeMeetings({
      ...test,
      householdsRepository: makeFakeHouseholdsRepository([alexAndSam]),
      audioStore: { ...audioStore, deleteEarlier: () => Promise.reject(new Error("Audio store unreachable")) },
    });
    await expect(failing.discardRecordingFor(alex, meetingId, slot.slotNumber)).rejects.toThrow("Audio store unreachable");

    const again = await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber);

    expect(again).toMatchObject({ ok: true, value: { status: "ended" } });
    expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId })).toBeUndefined();
    expect(await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber)).toEqual(again);
  });

  it("ends the Meeting after Lovekeep refused its recording, which closed the slot its upload was given", async () => {
    const test = setUp();
    const { meetings, audioStore } = test;
    const { meetingId, slot } = await recordedMeeting(test);
    const uploadSlot = await meetings.requestUploadSlotFor(alex, meetingId, undefined, { recording: slot.slotNumber });
    if (!uploadSlot.ok) throw new Error(uploadSlot.error);
    audioStore.receiveOfSize(uploadSlot.value, MAX_AUDIO_BYTES + 1);
    await meetings.confirmUploadFor(alex, meetingId);

    expect((await meetings.discardRecordingFor(alex, meetingId, slot.slotNumber)).ok).toBe(true);
  });

  it("refuses the Recording Member's partner, leaving the Meeting in progress", async () => {
    const test = setUp([alexAndLinkedSam]);
    const { meetingId, slot } = await recordedMeeting(test);

    expect(await test.meetings.discardRecordingFor(sam, meetingId, slot.slotNumber)).toEqual({ ok: false, error: "not-recording-member" });
    expect((await test.meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("in-progress");
  });

  it("refuses a discard that a confirm of the same recording beat, and keeps the recording", async () => {
    const test = setUp();
    const { meetings, meetingsRepository, audioStore } = test;
    const { meetingId, slot } = await recordedMeeting(test);
    audioStore.receive(slot, recording);
    const racing = racingMeetings(test, {
      discardRecording: async (...discarding) => {
        await meetings.confirmUploadFor(alex, meetingId);
        return meetingsRepository.discardRecording(...discarding);
      },
    });

    expect(await racing.discardRecordingFor(alex, meetingId, slot.slotNumber)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId })).toEqual(recording);
  });

  it("leaves room for a sixth Meeting after five false starts", async () => {
    const test = setUp();
    for (let started = 0; started < MAX_MEETINGS_PER_DAY; started += 1) {
      const { meetingId, slot } = await recordedMeeting(test);
      await test.meetings.discardRecordingFor(alex, meetingId, slot.slotNumber);
    }

    expect((await recordedMeeting(test)).slot.slotNumber).toBe(1);
  });
});

describe("confirmUploadFor, for a Household with no subscription", () => {
  const twoUploaded = async () => {
    const test = setUp();
    test.entitlementProvider.lapse(alexAndSam.id);
    const first = await uploadedMeetingId(test.meetings, test.audioStore);
    test.clock.set(new Date(now.getTime() + 3 * 60 * 60_000));
    const second = await uploadedMeetingId(test.meetings, test.audioStore);
    return { ...test, first, second };
  };

  it("takes the first recording confirmed, whichever Meeting it's from, and refuses the other, keeping no copy", async () => {
    const { meetings, meetingsRepository, audioStore, ranJobs, first, second } = await twoUploaded();

    expect((await meetings.confirmUploadFor(alex, second)).ok).toBe(true);
    expect(await meetings.confirmUploadFor(alex, first)).toEqual({ ok: false, error: "no-entitlement" });

    const audio = { householdId: alexAndSam.id, meetingId: first };
    expect(audioStore.uploadOf(audio)).toBeUndefined();
    expect(audioStore.keptAudioOf(audio)).toBeUndefined();
    expect((await meetingsRepository.find(alexAndSam.id, first))?.status).toBe("ended");
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(second)]);
  });

  it("refuses a confirm that loses the free Meeting while it keeps the audio, keeping no copy of that either", async () => {
    const test = await twoUploaded();
    const { meetings, meetingsRepository, audioStore, first, second } = test;
    const racing = racingMeetings(test, {
      markUploaded: async (...marking) => {
        await meetings.confirmUploadFor(alex, second);
        return meetingsRepository.markUploaded(...marking);
      },
    });

    expect(await racing.confirmUploadFor(alex, first)).toEqual({ ok: false, error: "no-entitlement" });
    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: first })).toBeUndefined();
  });

  const fails = async ({ meetingsRepository }: ReturnType<typeof setUp>, meetingId: MeetingId) => {
    await meetingsRepository.startProcessing(alexAndSam.id, meetingId, lease);
    await meetingsRepository.endProcessing(alexAndSam.id, meetingId, lease, { status: "failed", reason: "analysis-failed" });
  };

  it.each(["it subscribes", "the Meeting that was free fails"] as const)("takes the refused recording when it's uploaded again once %s", async (once) => {
    const test = await twoUploaded();
    const { meetings, audioStore, entitlementProvider, first, second } = test;
    await meetings.confirmUploadFor(alex, first);
    await meetings.confirmUploadFor(alex, second);
    expect(await meetings.requestUploadSlotFor(alex, second)).toEqual({ ok: false, error: "no-entitlement" });

    if (once === "it subscribes") entitlementProvider.subscribe(alexAndSam.id);
    else await fails(test, first);
    await uploadAudio(meetings, audioStore, second);

    expect(await meetings.confirmUploadFor(alex, second)).toMatchObject({ ok: true, value: { status: "uploaded" } });
  });

  it("refuses a retry of a failed Meeting that loses the free one to a confirm", async () => {
    const test = await twoUploaded();
    const { meetings, meetingsRepository, audioStore, first, second } = test;
    await meetings.confirmUploadFor(alex, first);
    await fails(test, first);
    const racing = racingMeetings(test, {
      retryProcessing: async (...retrying) => {
        await meetings.confirmUploadFor(alex, second);
        return meetingsRepository.retryProcessing(...retrying);
      },
    });

    expect(await racing.retryProcessingFor(alex, first)).toEqual({ ok: false, error: "no-entitlement" });
    expect((await meetingsRepository.find(alexAndSam.id, first))?.status).toBe("failed");
    expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: first })).toEqual(recording);
  });
});

describeOverlappingUploads("in-memory fakes", async () => ({
  meetingsRepository: makeFakeMeetingsRepository(),
  householdsRepository: makeFakeHouseholdsRepository([alexAndSam]),
}));

describe("confirmUploadFor, queueing the Meeting for processing", () => {
  it("queues the uploaded Meeting for processing", async () => {
    const { meetings, audioStore, ranJobs } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    await meetings.confirmUploadFor(alex, meetingId);

    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("queues it again each time the upload is confirmed again", async () => {
    const { meetings, audioStore, ranJobs } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    await meetings.confirmUploadFor(alex, meetingId);
    await meetings.confirmUploadFor(alex, meetingId);

    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId), processAlexAndSamsMeeting(meetingId)]);
  });

  it("queues the Meeting when the confirm is retried after the queue failed, though it was already marked uploaded", async () => {
    const { meetings, meetingsRepository, audioStore, workQueue, ranJobs } = setUp();
    const meetingId = await uploadedMeetingId(meetings, audioStore);

    workQueue.goesDown();
    await expect(meetings.confirmUploadFor(alex, meetingId)).rejects.toThrow("down");
    workQueue.comesBack();
    const slotForTheRetry = await meetings.requestUploadSlotFor(alex, meetingId);
    const retried = await meetings.confirmUploadFor(alex, meetingId);

    expect(slotForTheRetry).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("uploaded");
    expect(retried.ok).toBe(true);
    expect(ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("queues nothing for a confirm it refuses", async () => {
    const { meetings, audioStore, ranJobs } = setUp([alexAndLinkedSam]);
    const meetingId = await consentedMeetingId(meetings, alex);
    const beforeTheAudio = await meetings.confirmUploadFor(alex, meetingId);
    await uploadAudio(meetings, audioStore, meetingId);

    expect(beforeTheAudio).toEqual({ ok: false, error: "audio-not-uploaded" });
    expect(await meetings.confirmUploadFor(sam, meetingId)).toEqual({ ok: false, error: "not-recording-member" });
    expect(ranJobs).toEqual([]);
  });
});

describe("meetingFor", () => {
  it("tells the Meeting's status, in progress until its upload is confirmed", async () => {
    const { meetings, audioStore } = setUp();
    const meetingId = await consentedMeetingId(meetings, alex);
    const before = await meetings.meetingFor(alex, meetingId);
    await uploadAudio(meetings, audioStore, meetingId);
    await meetings.confirmUploadFor(alex, meetingId);

    expect(before).toEqual({ ok: true, value: expect.objectContaining({ id: meetingId, status: "in-progress" }) });
    expect(await meetings.meetingFor(alex, meetingId)).toEqual({
      ok: true,
      value: expect.objectContaining({ id: meetingId, status: "uploaded" }),
    });
  });

  it("still tells every Meeting's status after the Household's subscription lapses", async () => {
    const { meetings, meetingsRepository, audioStore, clock, entitlementProvider } = setUp();
    await holdUploadedMeetings(2, { meetings, audioStore, clock });
    entitlementProvider.lapse(alexAndSam.id);
    const held = await meetingsRepository.allFor(alexAndSam.id);

    expect(held).toHaveLength(2);
    for (const { id } of held) {
      expect(await meetings.meetingFor(alex, id)).toEqual({
        ok: true,
        value: expect.objectContaining({ id, status: "uploaded" }),
      });
    }
  });

  it("refuses another Household's Meeting as not found", async () => {
    const { meetings } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await startedMeetingId(meetings, jordan);

    expect(await meetings.meetingFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.meetingFor(alex, MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"))).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

describe("retryProcessingFor", () => {
  const failedMeetingId = async (
    test: ReturnType<typeof setUp>,
    reason: ProcessingFailureReason = "transcription-unavailable",
  ) => {
    const { meetings, meetingsRepository, audioStore, ranJobs } = test;
    const meetingId = await uploadedMeetingId(meetings, audioStore);
    await meetings.confirmUploadFor(alex, meetingId);
    await meetingsRepository.startProcessing(alexAndSam.id, meetingId, lease);
    await meetingsRepository.endProcessing(alexAndSam.id, meetingId, lease, { status: "failed", reason });
    ranJobs.length = 0;
    return meetingId;
  };

  it("puts a failed Meeting back to uploaded, with no reason, and queues its processing", async () => {
    const test = setUp();
    const meetingId = await failedMeetingId(test);

    const retried = await test.meetings.retryProcessingFor(alex, meetingId);

    expect(retried).toEqual({
      ok: true,
      value: expect.objectContaining({ id: meetingId, status: "uploaded", failureReason: null }),
    });
    expect(test.ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("refuses a Household with no subscription once a later Meeting spent its free one, until it subscribes", async () => {
    const test = setUp();
    test.entitlementProvider.lapse(alexAndSam.id);
    const failedId = await failedMeetingId(test);
    const laterId = await uploadedMeetingId(test.meetings, test.audioStore);
    await test.meetings.confirmUploadFor(alex, laterId);
    const laterLease = processingLease(lease.until);
    await test.meetingsRepository.startProcessing(alexAndSam.id, laterId, laterLease);
    await test.meetingsRepository.endProcessing(alexAndSam.id, laterId, laterLease, { status: "summarized" });
    test.ranJobs.length = 0;

    expect(await test.meetings.retryProcessingFor(alex, failedId)).toEqual({ ok: false, error: "no-entitlement" });
    expect((await test.meetingsRepository.find(alexAndSam.id, failedId))?.status).toBe("failed");
    expect(test.audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: failedId })).toEqual(recording);
    expect(test.ranJobs).toEqual([]);
    test.entitlementProvider.subscribe(alexAndSam.id);
    expect((await test.meetings.retryProcessingFor(alex, failedId)).ok).toBe(true);
  });

  it("answers a retry that lost its race to another one, which then failed again, with the Meeting failed again", async () => {
    const test = setUp();
    const meetingId = await failedMeetingId(test);
    const { meetingsRepository } = test;
    const otherRunsLease = processingLease(lease.until);
    const racedRetry: MeetingsRepository["retryProcessing"] = async (householdId, id) => {
      await meetingsRepository.retryProcessing(householdId, id, []);
      const lost = await meetingsRepository.retryProcessing(householdId, id, []);
      await meetingsRepository.startProcessing(householdId, id, otherRunsLease);
      await meetingsRepository.endProcessing(householdId, id, otherRunsLease, { status: "failed", reason: "analysis-failed" });
      return lost;
    };
    const racing = racingMeetings(test, { retryProcessing: racedRetry });

    expect(await racing.retryProcessingFor(alex, meetingId)).toEqual({
      ok: true,
      value: expect.objectContaining({ id: meetingId, status: "failed", failureReason: "analysis-failed" }),
    });
  });

  it("lets a Member other than the Recording Member retry", async () => {
    const test = setUp([alexAndLinkedSam]);
    const meetingId = await failedMeetingId(test);

    expect((await test.meetings.retryProcessingFor(sam, meetingId)).ok).toBe(true);
    expect(test.ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("answers a retry repeated, or two at once, with the uploaded Meeting, queueing it once", async () => {
    const test = setUp();
    const meetingId = await failedMeetingId(test);

    const atOnce = await Promise.all([
      test.meetings.retryProcessingFor(alex, meetingId),
      test.meetings.retryProcessingFor(alex, meetingId),
    ]);
    const repeated = await test.meetings.retryProcessingFor(alex, meetingId);

    expect([...atOnce, repeated].map((answer) => answer.ok && answer.value.status)).toEqual([
      "uploaded",
      "uploaded",
      "uploaded",
    ]);
    expect(test.ranJobs).toEqual([processAlexAndSamsMeeting(meetingId)]);
  });

  it("refuses a Meeting whose audio was deleted when it failed, which stays failed", async () => {
    const test = setUp();
    const meetingId = await failedMeetingId(test, "audio-empty");

    expect(await test.meetings.retryProcessingFor(alex, meetingId)).toEqual({ ok: false, error: "audio-gone" });
    expect(await test.meetingsRepository.find(alexAndSam.id, meetingId)).toMatchObject({
      status: "failed",
      failureReason: "audio-empty",
    });
    expect(test.ranJobs).toEqual([]);
  });

  it("refuses a Meeting processing was attempted for as many times as it may be, leaving it failed", async () => {
    const test = setUp();
    const meetingId = await failedMeetingId(test);
    let attempt = processingLease(lease.until);
    for (let claims = 1; claims < MAX_PROCESSING_ATTEMPTS; claims += 1) {
      await test.meetings.retryProcessingFor(alex, meetingId);
      await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, attempt);
      await test.meetingsRepository.endProcessing(alexAndSam.id, meetingId, attempt, {
        status: "failed",
        reason: "transcription-failed",
      });
      attempt = processingLease(attempt.until);
    }

    expect(await test.meetings.retryProcessingFor(alex, meetingId)).toEqual({ ok: false, error: "too-many-attempts" });
    expect((await test.meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("failed");
  });

  it("refuses a Meeting that hasn't failed", async () => {
    const test = setUp();
    const meetingId = await consentedMeetingId(test.meetings, alex);

    expect(await test.meetings.retryProcessingFor(alex, meetingId)).toEqual({ ok: false, error: "meeting-not-failed" });
    expect(test.ranJobs).toEqual([]);
  });

  it("refuses another Household's Meeting as not found", async () => {
    const test = setUp([alexAndSam, jordanAndRiley]);
    const meetingId = await failedMeetingId(test);

    expect(await test.meetings.retryProcessingFor(jordan, meetingId)).toEqual({ ok: false, error: "meeting-not-found" });
    expect((await test.meetingsRepository.find(alexAndSam.id, meetingId))?.status).toBe("failed");
  });
});

describe("pastMeetingsFor", () => {
  it("lists only the Household's own Meetings that are past recording", async () => {
    const { meetings, audioStore } = setUp([alexAndSam, jordanAndRiley]);
    const uploadedId = await consentedMeetingId(meetings, alex);
    await uploadAudio(meetings, audioStore, uploadedId);
    await meetings.confirmUploadFor(alex, uploadedId);
    await consentedMeetingId(meetings, alex);
    await startedMeetingId(meetings, jordan);

    expect(await meetings.pastMeetingsFor(alex)).toEqual({
      ok: true,
      value: { meetings: [expect.objectContaining({ id: uploadedId, status: "uploaded" })], nextBefore: null },
    });
  });

  it("pages back through the Meetings, a page at a time, from before the last one shown", async () => {
    const { meetings, meetingsRepository } = setUp();
    for (let day = 1; day <= PAST_MEETINGS_PAGE_SIZE + 1; day += 1) {
      const id = MeetingId.parse(randomUUID());
      await meetingsRepository.add({ id, householdId: alexAndSam.id, status: "in-progress", startedAt: new Date(Date.UTC(2026, 9, day, 17)) });
      await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id });
    }

    const first = await meetings.pastMeetingsFor(alex);
    const nextBefore = first.ok ? first.value.nextBefore : null;
    const second = await meetings.pastMeetingsFor(alex, nextBefore ? new Date(nextBefore) : undefined);

    expect(first.ok && first.value.meetings[0]?.startedAt).toBe("2026-10-21T17:00:00.000Z");
    expect(nextBefore).toBe("2026-10-02T17:00:00.000Z");
    expect(second).toEqual({
      ok: true,
      value: { meetings: [expect.objectContaining({ startedAt: "2026-10-01T17:00:00.000Z" })], nextBefore: null },
    });
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.pastMeetingsFor(alex)).toEqual({ ok: false, error: "household-not-set-up" });
  });
});
