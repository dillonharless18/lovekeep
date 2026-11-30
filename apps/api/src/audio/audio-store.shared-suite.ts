import { HouseholdId, MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { recording } from "../testing/recording";
import type { AudioStore, MeetingAudio, UploadSlot } from "./ports";

export type AudioStoreSubject = {
  readonly store: AudioStore;
  readonly now: () => Date;
  readonly upload: (slot: UploadSlot, audio: Uint8Array) => Promise<"stored" | "refused">;
};

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const firstMeeting: MeetingAudio = {
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
};
const secondMeeting: MeetingAudio = {
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
};
const otherHouseholdsMeeting: MeetingAudio = {
  householdId: jordanAndRileysId,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
};

const retriedRecording = new Uint8Array([0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x4d]);

const FIFTEEN_MINUTES = 15 * 60_000;

export const describeAudioStore = (
  name: string,
  makeSubject: () => Promise<AudioStoreSubject>,
  options: { readonly storeChecksSlotExpiry?: false } = {},
) => {
  describe(`AudioStore: ${name}`, () => {
    const uploaded = async (subject: AudioStoreSubject, audio: MeetingAudio, bytes = recording) => {
      const slot = await subject.store.uploadSlotFor(audio, new Date(subject.now().getTime() + FIFTEEN_MINUTES));
      const result = await subject.upload(slot, bytes);
      if (result !== "stored") throw new Error("The upload slot refused the audio");
    };

    it("keeps audio uploaded through a slot for that Meeting only", async () => {
      const subject = await makeSubject();

      await uploaded(subject, firstMeeting);

      expect(await subject.store.inspect(firstMeeting)).toBeDefined();
      expect(await subject.store.get(firstMeeting)).toEqual(recording);
      expect(await subject.store.inspect(secondMeeting)).toBeUndefined();
      expect(await subject.store.get(secondMeeting)).toBeUndefined();
    });

    it("hands out a slot that expires when asked, with what the upload must send", async () => {
      const subject = await makeSubject();
      const expiresAt = new Date(subject.now().getTime() + FIFTEEN_MINUTES);

      const slot = await subject.store.uploadSlotFor(firstMeeting, expiresAt);

      expect(slot).toMatchObject({ method: "PUT", expiresAt });
      expect(URL.canParse(slot.url)).toBe(true);
    });

    it("refuses to hand out a slot that would outlast an hour", async () => {
      const subject = await makeSubject();
      const anHourAndAMinute = new Date(subject.now().getTime() + 61 * 60_000);

      await expect(subject.store.uploadSlotFor(firstMeeting, anHourAndAMinute)).rejects.toThrow();
    });

    it("refuses to hand out a slot whose expiry isn't a time", async () => {
      const subject = await makeSubject();

      await expect(subject.store.uploadSlotFor(firstMeeting, new Date(Number.NaN))).rejects.toThrow();
    });

    it.skipIf(options.storeChecksSlotExpiry === false)("refuses an upload through a slot that has expired", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() - 60_000));

      expect(await subject.upload(slot, recording)).toBe("refused");
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
    });

    it("replaces the audio when it's uploaded again", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);

      await uploaded(subject, firstMeeting, retriedRecording);

      expect(await subject.store.get(firstMeeting)).toEqual(retriedRecording);
    });

    it("tells the audio's size, and a version that changes when it's uploaded again", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      const first = await subject.store.inspect(firstMeeting);

      await uploaded(subject, firstMeeting, retriedRecording);
      const second = await subject.store.inspect(firstMeeting);

      expect(first?.sizeBytes).toBe(recording.byteLength);
      expect(second?.sizeBytes).toBe(retriedRecording.byteLength);
      expect(second?.version).not.toBe(first?.version);
    });

    it("gives the audio at a version only while it's still that version", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      const confirmed = await subject.store.inspect(firstMeeting);
      if (!confirmed) throw new Error("The audio was uploaded");

      expect(await subject.store.get(firstMeeting, confirmed.version)).toEqual(recording);
      await uploaded(subject, firstMeeting, retriedRecording);
      expect(await subject.store.get(firstMeeting, confirmed.version)).toBeUndefined();
    });

    it("refuses an upload through a slot once that Meeting's slots are closed", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() + FIFTEEN_MINUTES));

      await subject.store.closeUploadSlots(firstMeeting);

      expect(await subject.upload(slot, recording)).toBe("refused");
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
    });

    it("hands out a working slot again for a Meeting whose slots were closed", async () => {
      const subject = await makeSubject();
      await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() + FIFTEEN_MINUTES));
      await subject.store.closeUploadSlots(firstMeeting);

      await uploaded(subject, firstMeeting);

      expect(await subject.store.get(firstMeeting)).toEqual(recording);
    });

    it("keeps a Meeting's slots open when another Meeting's slots are closed", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() + FIFTEEN_MINUTES));

      await subject.store.closeUploadSlots(secondMeeting);
      await subject.store.closeUploadSlots(otherHouseholdsMeeting);

      expect(await subject.upload(slot, recording)).toBe("stored");
    });

    it("refuses an upload through a slot handed out before the Household's audio was deleted", async () => {
      const subject = await makeSubject();
      const slot = await subject.store.uploadSlotFor(firstMeeting, new Date(subject.now().getTime() + FIFTEEN_MINUTES));

      await subject.store.deleteFor(alexAndSamsId);

      expect(await subject.upload(slot, recording)).toBe("refused");
      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
    });

    it("deletes one Meeting's audio, again without complaint, and no other's", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await uploaded(subject, secondMeeting);

      await subject.store.delete(firstMeeting);
      await subject.store.delete(firstMeeting);

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.get(secondMeeting)).toEqual(recording);
    });

    it("deletes all of a Household's audio, again without complaint, and no other Household's", async () => {
      const subject = await makeSubject();
      await uploaded(subject, firstMeeting);
      await uploaded(subject, secondMeeting);
      await uploaded(subject, otherHouseholdsMeeting);

      await subject.store.deleteFor(alexAndSamsId);
      await subject.store.deleteFor(alexAndSamsId);

      expect(await subject.store.inspect(firstMeeting)).toBeUndefined();
      expect(await subject.store.inspect(secondMeeting)).toBeUndefined();
      expect(await subject.store.get(otherHouseholdsMeeting)).toEqual(recording);
    });
  });
};
