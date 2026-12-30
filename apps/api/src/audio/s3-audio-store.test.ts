import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { recording } from "../testing/recording";
import { describeAudioStore, fifteenMinutesFrom, kept } from "./audio-store.shared-suite";
import type { AudioStore, UploadSlot } from "./ports";
import { makeS3AudioStore } from "./s3-audio-store";
import { makeStandInS3, s3Error } from "./stand-in-s3";

const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const audio = { householdId, meetingId, slotNumber: 1 };
const householdsKeys = `meeting-audio/${householdId}`;
const keptKey = `${householdsKeys}/${meetingId}/1`;
const markerKey = `${householdsKeys}/household`;
const uploadKey = `${householdsKeys}/uploads/${meetingId}/1`;

type StandInS3 = ReturnType<typeof makeStandInS3>;

const makeSubject = (answerInstead?: (s3: StandInS3, store: AudioStore) => Parameters<typeof makeStandInS3>[1]) => {
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00.400Z"));
  const s3: StandInS3 = makeStandInS3(clock, (request) => answerInstead?.(s3, store)?.(request));
  const store: AudioStore = makeS3AudioStore(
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
    s3.throughUrl("PUT", slot.url, slot.headers, bytes).status === 200 ? ("stored" as const) : ("refused" as const);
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
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host;x-amz-meta-marker-id");
    expect(slot.url).not.toMatch(/checksum/i);
    expect(slot.headers).toEqual({ "x-amz-meta-marker-id": expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  it("is refused an upload that leaves out the header it was handed out with", async () => {
    const { store, clock, upload } = makeSubject();
    const slot = await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));

    expect(await upload({ ...slot, headers: {} }, recording)).toBe("refused");
  });

  it("keeps working when another of the Household's first slots is handed out at the same moment", async () => {
    const { store, clock, upload } = makeSubject();
    const slots = [audio, { ...audio, slotNumber: 2 }];

    const handedOut = await Promise.all(slots.map((slot) => store.uploadSlotFor(slot, fifteenMinutesFrom(clock))));
    for (const slot of handedOut) await upload(slot, recording);

    for (const slot of slots) expect(await store.keep(slot)).toEqual({ sizeBytes: recording.byteLength });
  });

  it("is handed out once S3 stops answering that another write is under way", async () => {
    let conflicts = 0;
    const subject = makeSubject(() => ({ method }) => {
      if (method !== "PUT" || conflicts === 2) return undefined;
      conflicts += 1;
      return s3Error(409, "ConditionalRequestConflict");
    });

    await kept(subject, audio);

    expect(await subject.store.get(audio)).toEqual(recording);
  });
});

describe("an S3 audio store's marker for a Household", () => {
  it("never gets an id back: a write whose answer was lost is tried again with another", async () => {
    const other = { ...audio, slotNumber: 2 };
    const oldSlots: UploadSlot[] = [];
    const subject = makeSubject((s3, store) => async ({ method, path, headers }) => {
      if (method !== "PUT" || path !== `/${markerKey}` || s3.names().length > 0 || oldSlots.length > 0) return undefined;
      s3.put(markerKey, new Uint8Array(), { "x-amz-meta-marker-id": headers["x-amz-meta-marker-id"] ?? "" });
      oldSlots.push(await store.uploadSlotFor(other, fifteenMinutesFrom(subject.clock)));
      await store.deleteFor(householdId);
      return s3Error(500, "InternalError");
    });

    await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
    for (const slot of oldSlots) await subject.upload(slot, recording);

    expect(oldSlots).toHaveLength(1);
    expect(await subject.store.inspect(other)).toBeUndefined();
    expect(await subject.store.keep(other)).toBeUndefined();
  });

  it("is left alone when it has no id, and no slot is handed out", async () => {
    const { store, s3, clock } = makeSubject();
    s3.put(markerKey, new Uint8Array());

    await expect(store.uploadSlotFor(audio, fifteenMinutesFrom(clock))).rejects.toThrow("no marker id");

    expect(s3.metadataOf(markerKey)).toEqual({});
  });
});

const copied = { status: 200, body: "<CopyObjectResult><ETag>1</ETag></CopyObjectResult>" };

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
    ["S3 answers so", [copied], false],
    ["S3 answers 500, then 412 to the client's own retry", [s3Error(500, "InternalError"), s3Error(412, "PreconditionFailed")], false],
    ["another slot was handed out meanwhile", [copied], true],
  ])("brings no audio back when its copy lands after the Household's audio was deleted and %s", async (_, answers, isReopened) => {
    const answering = answers.values();
    const subject = makeSubject((s3, store) => async (request) => {
      if (!isCopy(request)) return undefined;
      const metadata = s3.metadataOf(uploadKey);
      if (metadata) {
        await store.deleteFor(householdId);
        if (isReopened) await store.uploadSlotFor({ ...audio, slotNumber: 2 }, fifteenMinutesFrom(subject.clock));
        s3.put(keptKey, recording, metadata);
      }
      return answering.next().value;
    });
    const slot = await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
    await subject.upload(slot, recording);

    expect(await subject.store.keep(audio)).toBeUndefined();
    expect(subject.s3.names()).toEqual(isReopened ? [markerKey] : []);
  });

  it("deletes kept audio from another marker, leaving a valid upload to be kept next", async () => {
    const subject = makeSubject();
    const slot = await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
    subject.s3.put(keptKey, new Uint8Array([1]), { "x-amz-meta-marker-id": "another-marker" });
    await subject.upload(slot, recording);

    expect(await subject.store.keep(audio)).toBeUndefined();
    expect(await subject.store.keep(audio)).toEqual({ sizeBytes: recording.byteLength });
  });

  it.each([
    ["beside its Household's marker", [markerKey]],
    ["without a marker", []],
  ])("refuses kept audio without a marker id %s, and deletes nothing", async (_, standing) => {
    const { store, s3 } = makeSubject();
    for (const key of [...standing, keptKey]) s3.put(key, recording, key === markerKey ? { "x-amz-meta-marker-id": "a-marker" } : {});

    await expect(store.keep(audio)).rejects.toThrow("no marker id");

    expect(s3.names()).toEqual([keptKey, ...standing]);
  });
});

describe("an S3 audio store after a Household's audio was deleted", () => {
  it("leaves only the new marker once it has refused to keep an upload through an old slot", async () => {
    const { store, clock, s3, upload } = makeSubject();
    const oldSlot = await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));
    await store.deleteFor(householdId);
    await store.uploadSlotFor({ ...audio, slotNumber: 2 }, fifteenMinutesFrom(clock));
    await upload(oldSlot, recording);

    expect(await store.keep(audio)).toBeUndefined();

    expect(s3.names()).toEqual([markerKey]);
  });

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

describe("an S3 audio store inspecting an upload", () => {
  it("refuses one without a marker id, and deletes nothing", async () => {
    const { store, clock, s3 } = makeSubject();
    await store.uploadSlotFor(audio, fifteenMinutesFrom(clock));
    s3.put(uploadKey, recording);

    await expect(store.inspect(audio)).rejects.toThrow("no marker id");

    expect(s3.names()).toEqual([markerKey, uploadKey]);
  });
});

describe("an S3 audio store reading kept audio", () => {
  it("fails with the error's name and no id when the audio breaks off", async () => {
    const body = new Readable({ read: () => body.destroy(Object.assign(new Error(`lost ${keptKey}`), { code: "ECONNRESET" })) });
    const { store } = makeSubject(() => () => ({ status: 200, body }));

    await expect(store.get(audio)).rejects.toThrow(/^Audio storage failed: ECONNRESET$/);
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
