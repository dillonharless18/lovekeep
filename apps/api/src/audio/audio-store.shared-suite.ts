import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Clock } from "../clock/ports";
import { recording } from "../testing/recording";
import { SLOT_CEILING_MS } from "./meeting-audio";
import type { AudioStore, ReadSlot, SlotAudio, UploadSlot } from "./ports";

export type AudioStoreSubject = {
  readonly store: AudioStore;
  readonly now: () => Date;
  readonly upload: (slot: UploadSlot, audio: Uint8Array) => Promise<"stored" | "refused">;
  readonly download: (slot: ReadSlot) => Promise<Uint8Array | undefined>;
  readonly waitUntil: (time: Date) => Promise<void>;
};

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const firstMeeting: SlotAudio = {
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  slotNumber: 9,
};
const nextSlot: SlotAudio = { ...firstMeeting, slotNumber: 10 };
const secondMeeting: SlotAudio = {
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
  slotNumber: 1,
};
const otherHouseholdsMeeting: SlotAudio = {
  householdId: jordanAndRileysId,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  slotNumber: 1,
};

const retriedRecording = new Uint8Array([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x4d]);

const A_MINUTE = 60_000;
const FIFTEEN_MINUTES = 15 * A_MINUTE;
const A_MINUTE_OF_CLOCK_DIFFERENCE = A_MINUTE;
const A_SECOND = 1_000;
const PAST_THE_CEILING = SLOT_CEILING_MS + A_MINUTE;

type StoreThroughSlots = Pick<AudioStoreSubject, "store" | "now" | "upload">;

export const fifteenMinutesFrom = (clock: Pick<Clock, "now">): Date => new Date(clock.now().getTime() + FIFTEEN_MINUTES);

export const readSlotOrThrow = async (store: AudioStore, audio: SlotAudio, expiresAt: Date) => {
  const slot = await store.readSlotFor(audio, expiresAt);
  if (!slot) throw new Error("No read slot for the kept audio");
  return slot;
};

const uploaded = async (subject: StoreThroughSlots, audio: SlotAudio, bytes = recording) => {
  const slot = await subject.store.uploadSlotFor(audio, fifteenMinutesFrom(subject));
  const result = await subject.upload(slot, bytes);
  if (result !== "stored") throw new Error("The upload slot refused the audio");
};

export const kept = async (subject: StoreThroughSlots, audio: SlotAudio, bytes = recording) => {
  await uploaded(subject, audio, bytes);
  const keeping = await subject.store.keep(audio);
  if (!keeping) throw new Error("The upload wasn't kept");
  return keeping;
};

export const describeAudioStore = (
  name: string,
  makeSubject: () => Promise<AudioStoreSubject>,
  {
    uploadAfterDeletion = "refused",
    tellsOldSlotsFromNew = true,
  }: { readonly uploadAfterDeletion?: "refused" | "stored"; readonly tellsOldSlotsFromNew?: boolean } = {},
) => {
  describe(`AudioStore: ${name}`, () => {

    it("holds audio uploaded through a slot for that Meeting only, and keeps none of it until asked", async () => {
      const subject = await makeSubject();

      await uploaded(subject, firstMeeting);

      expect(await subject.store.inspect(firstMeeting)).toEqual({ sizeBytes: recording.byteLength });
      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(secondMeeting)).toBeUndefined();
    });

    it("keeps the upload as the slot's audio, which no upload can change afterwards", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, fifteenMinutesFrom(subject));
      await subject.upload(slot, recording);

      const keeping = await subject.store.keep(firstMeeting);
      await subject.upload(slot, retriedRecording);

      expect(keeping).toEqual({ sizeBytes: recording.byteLength });
      expect(await subject.store.get(firstMeeting)).toEqual(recording);
    });

    it("removes the upload once it's kept", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);

      expect(await subject.store.keep(firstMeeting)).toBeDefined();

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
    });

    it("keeps nothing for a slot nothing was uploaded through", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);

      expect(await subject.store.keep(nextSlot)).toBeUndefined();
      expect(await subject.store.keep(secondMeeting)).toBeUndefined();
      expect(await subject.store.get(nextSlot)).toBeUndefined();
    });

    it("clears the uploads of the Meetings named, leaving kept audio and other Households' uploads", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      await uploaded(subject, otherHouseholdsMeeting);

      await subject.store.clearUploads(alexAndSamsId, [firstMeeting, secondMeeting, otherHouseholdsMeeting]);
      await subject.store.clearUploads(HouseholdId.parse("5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b"), [firstMeeting]);

      expect(await subject.store.inspect(secondMeeting)).toBeUndefined();
      expect(await subject.store.get(firstMeeting)).toEqual(recording);
      expect(await subject.store.inspect(otherHouseholdsMeeting)).toBeDefined();
    });

    it("clears a Meeting's uploads up to the slot named, leaving its later slots' and every Meeting's not named", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      await uploaded(subject, nextSlot);

      await subject.store.clearUploads(alexAndSamsId, [firstMeeting]);

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(nextSlot)).toBeDefined();
      expect(await subject.store.inspect(secondMeeting)).toBeDefined();
    });

    it("hands out a slot that expires when asked, with what the upload must send", async () => {
      const subject = await makeSubject();
      const expiresAt = fifteenMinutesFrom(subject);

      const slot = await subject.store.uploadSlotFor(firstMeeting, expiresAt);

      expect(slot).toMatchObject({ method: "PUT", expiresAt });
      expect(URL.canParse(slot.url)).toBe(true);
    });

    it("refuses to hand out a slot that would outlast an hour", async () => {
      const subject = await makeSubject();
      const pastTheCeiling = new Date(subject.now().getTime() + PAST_THE_CEILING);

      await expect(subject.store.uploadSlotFor(firstMeeting, pastTheCeiling)).rejects.toThrow();
    });

    it("refuses to hand out a slot whose expiry isn't a time", async () => {
      const subject = await makeSubject();

      await expect(subject.store.uploadSlotFor(firstMeeting, new Date(Number.NaN))).rejects.toThrow();
    });

    it("refuses to hand out a slot whose expiry has passed", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      const aMinuteAgo = new Date(subject.now().getTime() - A_MINUTE);

      await expect(subject.store.uploadSlotFor(secondMeeting, aMinuteAgo)).rejects.toThrow();
      await expect(subject.store.readSlotFor(firstMeeting, aMinuteAgo)).rejects.toThrow();
    });

    it("refuses an upload through a slot that has expired", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() + A_SECOND));

      await subject.waitUntil(new Date(slot.expiresAt.getTime() + A_SECOND));

      expect(await subject.upload(slot, recording)).toBe("refused");
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
    });

    it("replaces the upload when it's uploaded again", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);

      await uploaded(subject, firstMeeting, retriedRecording);

      expect((await subject.store.inspect(firstMeeting))?.sizeBytes).toBe(retriedRecording.byteLength);
    });

    it("keeps a slot's audio once: keeping again changes nothing", async () => {
      const subject = await makeSubject();
      const confirmed = await kept(subject, firstMeeting);

      expect(await kept(subject, firstMeeting, retriedRecording)).toEqual(confirmed);
      expect(await subject.store.get(firstMeeting)).toEqual(recording);
    });

    it("holds no audio for an upload through a slot handed out before the Household's audio was deleted", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, fifteenMinutesFrom(subject));

      await subject.store.deleteFor(alexAndSamsId);

      expect(await subject.upload(slot, recording)).toBe(uploadAfterDeletion);
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.keep(firstMeeting)).toBeUndefined();
      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect((await subject.store.audioHeldFor(alexAndSamsId))?.holdsKeptAudio ?? false).toBe(false);
    });

    it.skipIf(!tellsOldSlotsFromNew)("holds no audio for an upload through a slot from before the deletion, even once the Household has a new slot, which works", async () => {
      const subject = await makeSubject();
      const oldSlot = await subject.store.uploadSlotFor(firstMeeting, fifteenMinutesFrom(subject));
      await subject.store.deleteFor(alexAndSamsId);
      const newSlot = await subject.store.uploadSlotFor(nextSlot, fifteenMinutesFrom(subject));

      await subject.upload(oldSlot, recording);
      await subject.upload(newSlot, recording);

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.keep(firstMeeting)).toBeUndefined();
      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect(await subject.store.keep(nextSlot)).toEqual({ sizeBytes: recording.byteLength });
    });

    it("keeps each slot's audio apart: what lands late in an earlier slot never changes a later one's", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await uploaded(subject, nextSlot, retriedRecording);

      await subject.store.keep(firstMeeting);
      expect((await subject.store.inspect(nextSlot))?.sizeBytes).toBe(retriedRecording.byteLength);
      await kept(subject, nextSlot, retriedRecording);

      expect(await subject.store.get(nextSlot)).toEqual(retriedRecording);
      expect(await subject.store.get(firstMeeting)).toEqual(recording);
    });

    it("deletes a Meeting's audio in slots before the one named, again without complaint, leaving its own and other Meetings'", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, firstMeeting);
      const named = await kept(subject, nextSlot);
      await uploaded(subject, nextSlot);
      await kept(subject, secondMeeting);

      await subject.store.deleteEarlier(nextSlot);
      await subject.store.deleteEarlier(nextSlot);
      await subject.store.deleteEarlier(otherHouseholdsMeeting);

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(nextSlot)).toBeDefined();
      expect(await subject.store.get(nextSlot)).toEqual(recording);
      expect(await subject.store.get(secondMeeting)).toEqual(recording);
    });

    it("hands out a read slot for kept audio, telling its size, through which it can be read", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      const expiresAt = fifteenMinutesFrom(subject);

      const slot = await subject.store.readSlotFor(firstMeeting, expiresAt);

      expect(slot).toMatchObject({ sizeBytes: recording.byteLength, expiresAt });
      expect(slot && (await subject.download(slot))).toEqual(recording);
    });

    it("tells an empty recording's size as nothing through its read slot", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting, new Uint8Array());

      const slot = await subject.store.readSlotFor(firstMeeting, fifteenMinutesFrom(subject));

      expect(slot?.sizeBytes).toBe(0);
    });

    it("reads nothing through a read slot that has expired", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      const shortLived = new Date(subject.now().getTime() + A_SECOND);
      const slot = await readSlotOrThrow(subject.store, firstMeeting, shortLived);

      await subject.waitUntil(new Date(slot.expiresAt.getTime() + A_SECOND));

      expect(await subject.download(slot)).toBeUndefined();
    });

    it("reads the Meeting's kept audio as it is now: nothing once deleted, and the audio kept afterwards", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      const slot = await readSlotOrThrow(subject.store, firstMeeting, fifteenMinutesFrom(subject));

      await subject.store.delete(firstMeeting);
      const afterDelete = await subject.download(slot);
      await kept(subject, firstMeeting, retriedRecording);

      expect(afterDelete).toBeUndefined();
      expect(await subject.download(slot)).toEqual(retriedRecording);
    });

    it("hands out no read slot for audio only uploaded, or no audio at all", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      const expiresAt = fifteenMinutesFrom(subject);

      expect(await subject.store.readSlotFor(secondMeeting, expiresAt)).toBeUndefined();
      expect(await subject.store.readSlotFor(otherHouseholdsMeeting, expiresAt)).toBeUndefined();
    });

    it("refuses to hand out a read slot that would outlast an hour", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      const pastTheCeiling = new Date(subject.now().getTime() + PAST_THE_CEILING);

      await expect(subject.store.readSlotFor(firstMeeting, pastTheCeiling)).rejects.toThrow();
    });

    it("deletes a Meeting's kept audio and its upload, again without complaint, leaving other Meetings' audio", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, firstMeeting, retriedRecording);
      await uploaded(subject, nextSlot);
      await kept(subject, secondMeeting);
      const expiresAt = fifteenMinutesFrom(subject);

      await subject.store.delete(firstMeeting);
      await subject.store.delete(firstMeeting);
      await subject.store.delete(otherHouseholdsMeeting);

      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(nextSlot)).toBeUndefined();
      expect(await subject.store.readSlotFor(firstMeeting, expiresAt)).toBeUndefined();
      expect(await subject.store.get(secondMeeting)).toEqual(recording);
    });

    it("names each Household with audio stored, or only a slot handed out", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await subject.store.uploadSlotFor(otherHouseholdsMeeting, fifteenMinutesFrom(subject));

      expect((await subject.store.householdsHoldingAudio()).toSorted()).toEqual([alexAndSamsId, jordanAndRileysId]);
    });

    it("tells whether a Household keeps any audio, and nothing of one it holds none for", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      await uploaded(subject, otherHouseholdsMeeting);

      expect(await subject.store.audioHeldFor(alexAndSamsId)).toMatchObject({ holdsKeptAudio: true });
      expect(await subject.store.audioHeldFor(jordanAndRileysId)).toMatchObject({ holdsKeptAudio: false });
      expect(await subject.store.audioHeldFor(HouseholdId.parse("5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b"))).toBeUndefined();
    });

    it("tells the slots a Household holds audio in, and whether it's kept", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, nextSlot);
      await uploaded(subject, secondMeeting);
      await kept(subject, otherHouseholdsMeeting);

      const { audio = [], unreadable } = (await subject.store.audioHeldFor(alexAndSamsId)) ?? {};

      expect(unreadable).toBe(0);
      expect(audio).toHaveLength(3);
      expect(audio).toEqual(
        expect.arrayContaining([
          { meetingId: firstMeeting.meetingId, slotNumber: firstMeeting.slotNumber, isKept: true },
          { meetingId: nextSlot.meetingId, slotNumber: nextSlot.slotNumber, isKept: false },
          { meetingId: secondMeeting.meetingId, slotNumber: secondMeeting.slotNumber, isKept: false },
        ]),
      );
    });

    it("tells when each Household's audio, or only its slot, was last written", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await subject.store.uploadSlotFor(otherHouseholdsMeeting, fifteenMinutesFrom(subject));

      for (const householdId of [alexAndSamsId, jordanAndRileysId]) {
        const held = await subject.store.audioHeldFor(householdId);
        expect(Math.abs((held?.lastWrittenAt.getTime() ?? 0) - subject.now().getTime())).toBeLessThan(A_MINUTE_OF_CLOCK_DIFFERENCE);
      }
    });

    it("no longer names a Household once its audio is deleted", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, otherHouseholdsMeeting);

      await subject.store.deleteFor(alexAndSamsId);

      expect(await subject.store.householdsHoldingAudio()).toEqual([jordanAndRileysId]);
    });

    it("deletes all of a Household's audio, again without complaint, and no other Household's", async () => {
      const subject = await makeSubject();
      await kept(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      await kept(subject, otherHouseholdsMeeting);

      await subject.store.deleteFor(alexAndSamsId);
      await subject.store.deleteFor(alexAndSamsId);

      expect(await subject.store.get(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(secondMeeting)).toBeUndefined();
      expect(await subject.store.get(otherHouseholdsMeeting)).toEqual(recording);
    });
  });
};
