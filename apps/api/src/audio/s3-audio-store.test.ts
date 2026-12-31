import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { recording } from "../testing/recording";
import { describeAudioStore, fifteenMinutesFrom, kept } from "./audio-store.shared-suite";
import type { UploadSlot } from "./ports";
import { makeS3AudioStore } from "./s3-audio-store";
import { makeStandInS3, s3Error } from "./stand-in-s3";

const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const audio = { householdId, meetingId, slotNumber: 1 };
const householdsKeys = `meeting-audio/${householdId}`;
const keptKey = `${householdsKeys}/${meetingId}/1`;
const uploadKey = `${householdsKeys}/uploads/${meetingId}/1`;

type StandInS3 = ReturnType<typeof makeStandInS3>;

const makeSubject = (answerInstead?: (s3: StandInS3) => Parameters<typeof makeStandInS3>[1]) => {
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00.400Z"));
  const s3: StandInS3 = makeStandInS3(clock, (request) => answerInstead?.(s3)?.(request));
  const store = makeS3AudioStore(
    {
      region: "us-east-1",
      bucket: "recordings",
      keyPrefix: "meeting-audio",
      credentials: { accessKeyId: "test-key", secretAccessKey: "test-secret" },
      requestHandler: s3.requestHandler,
    },
    clock,
  );
  const upload = async (slot: UploadSlot, bytes: Uint8Array) =>
    s3.throughUrl("PUT", slot.url, bytes).status === 200 ? ("stored" as const) : ("refused" as const);
  return { clock, s3, store, now: clock.now, upload };
};

const isCopy = ({ headers }: { headers: Readonly<Record<string, string>> }) => headers["x-amz-copy-source"] !== undefined;

describeAudioStore(
  "Amazon S3's client over a stand-in S3",
  async () => {
    const { clock, s3, ...subject } = makeSubject();
    return {
      ...subject,
      download: async (slot) => {
        const { status, body } = s3.throughUrl("GET", slot.url);
        return status === 200 && body instanceof Uint8Array ? body : undefined;
      },
      waitUntil: async (time) => clock.set(time),
    };
  },
  { uploadAfterDeletion: "stored" },
);

describe("an S3 audio store's upload slot", () => {
  it("is an https URL for one object, signed without the checksum of a body it hasn't seen, that never outlasts its expiry", async () => {
    const { store, clock } = makeSubject();

    const slot = await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));

    const url = new URL(slot.url);
    expect(url.protocol).toBe("https:");
    expect(url.pathname).toBe(`/${uploadKey}`);
    expect(url.searchParams.get("X-Amz-Date")).toBe("20261120T170000Z");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
    expect(slot.url).not.toMatch(/checksum/i);
    expect(slot.headers).toEqual({});
  });
});

describe("an S3 audio store keeping an upload", () => {
  it("tries again when S3 answers that another write is under way", async () => {
    let conflicts = 0;
    const subject = makeSubject(() => (request) => {
      if (!isCopy(request) || conflicts === 2) return undefined;
      conflicts += 1;
      return s3Error(409, "ConditionalRequestConflict");
    });

    await kept(subject, audio);

    expect(await subject.store.get(audio)).toEqual(recording);
  });

  it.each([
    ["other writes stay under way", s3Error(409, "ConditionalRequestConflict"), "ConditionalRequestConflict"],
    ["a copy answered 200 carries an error", s3Error(200, "InternalError"), "InternalError"],
  ])("fails, leaving the upload, when %s", async (_, answer, name) => {
    const subject = makeSubject(() => (request) => (isCopy(request) ? answer : undefined));

    await expect(kept(subject, audio)).rejects.toThrow(name);

    expect(await subject.store.inspect(audio)).toBeDefined();
  });

  it("keeps nothing, leaving the upload, when a copy answered 200 left no audio", async () => {
    const subject = makeSubject(() => (request) => (isCopy(request) ? { status: 200, body: "<CopyObjectResult/>" } : undefined));
    const slot = await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
    await subject.upload(slot, recording);

    expect(await subject.store.keep(audio)).toBeUndefined();
    expect(await subject.store.inspect(audio)).toBeDefined();
  });

  it.each([
    ["S3 answers so", [{ status: 200, body: "<CopyObjectResult><ETag>1</ETag></CopyObjectResult>" }]],
    ["S3 answers 500, then 412 to the client's own retry", [s3Error(500, "InternalError"), s3Error(412, "PreconditionFailed")]],
  ])("brings no audio back when its copy lands after the Household's audio was deleted and %s", async (_, answers) => {
    const answering = answers.values();
    const subject = makeSubject((s3) => (request) => {
      if (!isCopy(request)) return undefined;
      for (const key of s3.names()) s3.remove(key);
      s3.put(keptKey, recording);
      return answering.next().value;
    });
    const slot = await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
    await subject.upload(slot, recording);

    expect(await subject.store.keep(audio)).toBeUndefined();
    expect(subject.s3.names()).toEqual([]);
  });
});

describe("an S3 audio store after a Household's audio was deleted", () => {
  it("still names the Household, and nothing else the bucket holds, when an upload lands late, so the audio sweep can delete it", async () => {
    const { store, clock, s3, upload } = makeSubject();
    const slot = await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));
    await store.deleteFor(householdId);

    await upload(slot, recording);
    for (const key of ["meeting-audio/unexpected/1", `transcripts/${meetingId}/1`]) s3.put(key, recording);

    expect(await store.householdsHoldingAudio()).toEqual([householdId]);
    expect(await store.audioHeldFor(householdId)).toMatchObject({ holdsKeptAudio: false, lastWrittenAt: clock.now() });
    await store.deleteFor(householdId);
    expect(await store.householdsHoldingAudio()).toEqual([]);
  });
});

describe("an S3 audio store telling and deleting audio by its exact names", () => {
  const lookalikes = [`${meetingId}-old`, `${meetingId}/abc`, `uploads/${meetingId}-old`, `uploads/${meetingId}/1/2`].map((name) => `${householdsKeys}/${name}`);

  it("counts names Lovekeep never gives as unreadable, and leaves them when it deletes a Meeting's audio", async () => {
    const subject = makeSubject();
    await kept(subject, audio);
    for (const key of [...lookalikes, `${householdsKeys}/${meetingId}`, uploadKey]) subject.s3.put(key, recording);

    expect(await subject.store.audioHeldFor(householdId)).toMatchObject({ unreadable: lookalikes.length });
    await subject.store.deleteEarlier({ ...audio, slotNumber: 2 });
    await subject.store.delete(audio);

    expect(subject.s3.names()).toEqual([...lookalikes, `${householdsKeys}/household`].toSorted());
  });
});

describe("an S3 audio store S3 refuses", () => {
  it.each([
    [403, "AccessDenied"],
    [404, "NoSuchBucket"],
  ])("fails on %i %s with the error's name and no id", async (status, code) => {
    const { store, clock } = makeSubject(() => () => s3Error(status, code, `not allowed on ${keptKey}`));

    for (const asking of [
      () => store.get(audio),
      () => store.delete(audio),
      () => store.householdsHoldingAudio(),
      () => store.uploadSlotFor(audio, fifteenMinutesFrom(clock)),
    ]) {
      const error = await asking().catch((thrown: unknown) => thrown);
      expect(error).toMatchObject({ name: code, message: `Audio storage failed: ${code}` });
      expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(new RegExp(`${meetingId}|${householdId}`));
    }
  });
});
