import { DeleteObjectCommand, paginateListObjectsV2, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { MeetingId } from "@lovekeep/shared";
import { afterAll, describe, expect, it } from "vitest";
import { systemClock } from "../clock/system-clock";
import { freshStorageName } from "../testing/fresh-storage-name";
import { decideTestCorner } from "../testing/aws-test-corner";
import { alexAndSam } from "../testing/households";
import { describeAudioStore, fifteenMinutesFrom, kept, readSlotOrThrow } from "./audio-store.shared-suite";
import type { ReadSlot, UploadSlot } from "./ports";
import { makeS3AudioStore } from "./s3-audio-store";

const bucket = process.env.LOVEKEEP_AWS_TEST_BUCKET ?? "";
const region = process.env.AWS_REGION ?? "";
const isAsked = bucket !== "" && region !== "";
const corner = decideTestCorner(bucket);
if (isAsked && corner.kind === "refuse") throw new Error(corner.reason);

const run = freshStorageName("audio-test");

const storeUnder = (keyPrefix: string) => makeS3AudioStore({ region, bucket, keyPrefix }, systemClock);
const nextPrefix = () => `${run}/${freshStorageName("case")}`;

const upload = async (slot: UploadSlot, audio: Uint8Array) => {
  const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body: audio });
  return response.ok ? "stored" : "refused";
};

const download = async (slot: ReadSlot) => {
  const response = await fetch(slot.url);
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
};

describe.skipIf(!isAsked)("on real S3 (runs only with LOVEKEEP_AWS_TEST_BUCKET and AWS_REGION set)", () => {
  const client = new S3Client({ region: region || "us-east-1" });

  afterAll(async () => {
    for await (const { Contents = [] } of paginateListObjectsV2({ client }, { Bucket: bucket, Prefix: `${run}/` })) {
      for (const { Key } of Contents) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
    }
  });

  describeAudioStore(
    "Amazon S3",
    async () => ({
      store: storeUnder(nextPrefix()),
      now: systemClock.now,
      upload,
      download,
      waitUntil: (time) => new Promise((resolve) => setTimeout(resolve, Math.max(0, time.getTime() - Date.now()))),
    }),
    { uploadAfterDeletion: "stored" },
  );

  const meeting = { householdId: alexAndSam.id, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };
  const audio = new Uint8Array([1, 2, 3]);

  it("lets an upload slot only write its own upload, and a read slot only read", async () => {
    const store = storeUnder(nextPrefix());
    const slot = await store.uploadSlotFor(meeting, fifteenMinutesFrom(systemClock));
    const keptAudioUrl = slot.url.replace(`/uploads/${meeting.meetingId}`, `/${meeting.meetingId}`);
    expect(keptAudioUrl).not.toBe(slot.url);
    expect(await upload({ ...slot, url: keptAudioUrl }, audio)).toBe("refused");
    await kept({ store, now: systemClock.now, upload }, meeting, audio);
    const readSlot = await readSlotOrThrow(store, meeting, fifteenMinutesFrom(systemClock));

    expect((await fetch(slot.url)).status).toBe(403);
    expect((await fetch(slot.url, { method: "DELETE" })).status).toBe(403);
    expect((await fetch(readSlot.url, { method: "PUT", body: new Uint8Array([9]) })).status).toBe(403);
    expect((await fetch(readSlot.url, { method: "DELETE" })).status).toBe(403);
    expect(await store.get(meeting)).toEqual(audio);
  });

  it("refuses an upload without the slot's header, and never keeps one from before a deletion, even once the Household has another slot", async () => {
    const store = storeUnder(nextPrefix());
    const slot = await store.uploadSlotFor(meeting, fifteenMinutesFrom(systemClock));
    await store.deleteFor(meeting.householdId);
    const nextSlots = [2, 3].map((slotNumber) => ({ ...meeting, slotNumber }));
    const handedOut = await Promise.all(nextSlots.map((next) => store.uploadSlotFor(next, fifteenMinutesFrom(systemClock))));

    expect(await upload({ ...slot, headers: {} }, audio)).toBe("refused");
    expect(await upload(slot, audio)).toBe("stored");
    for (const next of handedOut) expect(await upload(next, audio)).toBe("stored");

    expect(await store.inspect(meeting)).toBeUndefined();
    expect(await store.keep(meeting)).toBeUndefined();
    expect(await store.get(meeting)).toBeUndefined();
    for (const next of nextSlots) expect(await store.keep(next)).toEqual({ sizeBytes: audio.byteLength });
  });

  it("deletes a Meeting's audio by its exact names", async () => {
    const keyPrefix = nextPrefix();
    const store = storeUnder(keyPrefix);
    const Key = `${keyPrefix}/${meeting.householdId}/${meeting.meetingId}-old`;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body: audio }));
    await kept({ store, now: systemClock.now, upload }, meeting, audio);

    await store.delete(meeting);

    expect(await store.audioHeldFor(meeting.householdId)).toMatchObject({ audio: [], unreadable: 1 });
  });
});
