import { HouseholdId, MeetingId, MemberId, ProcessingFailureReason, type MeetingStatus, type PhoneId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { processingLease, type Consent, type Meeting } from "./core";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { storeFailed, storeUploaded } from "../testing/meetings";
import { alexsPhoneId, alexsTabletId } from "../testing/phones";
import type { MeetingsRepository } from "./ports";

const alexAndSamsId = alexAndSam.id;
const jordanAndRileysId = jordanAndRiley.id;
const accepted = { uploadSlotNumber: 1, uploadRecordingNumber: 1 };
const lease = processingLease(new Date("2026-11-20T18:00:00.000Z"));

const meeting = (id: string, householdId: HouseholdId, startedAt: string): Meeting => ({
  id: MeetingId.parse(id),
  householdId,
  status: "in-progress",
  startedAt: new Date(startedAt),
});

const alexAndSamsMeeting = meeting("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", alexAndSamsId, "2026-11-20T17:00:00.000Z");
const jordanAndRileysMeeting = meeting("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e", jordanAndRileysId, "2026-11-20T16:00:00.000Z");

const laterMeeting = meeting("7d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a", alexAndSamsId, "2026-11-27T17:00:00.000Z");
const latestMeeting = meeting("7e5f6a7b-8c9d-4e0f-9a1b-2c3d4e5f6a7b", alexAndSamsId, "2026-12-04T17:00:00.000Z");

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const alexAndSamsConsent: Consent = {
  givenAt: new Date("2026-11-20T17:02:00.000Z"),
  recordingMemberId: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
};
const alexsRevealWithConsent = { memberId: alexId, givenAt: alexAndSamsConsent.givenAt };

export const describeMeetingsRepository = (
  name: string,
  makeRepository: () => Promise<MeetingsRepository>,
) => {
  describe(`MeetingsRepository: ${name}`, () => {
    it("finds the Household's Meeting in progress, and only its own", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(alexAndSamsMeeting);
      expect(await repository.inProgressFor(jordanAndRileysId)).toBeUndefined();
    });

    it("keeps who started a Meeting, and on which phone when that's known", async () => {
      const repository = await makeRepository();
      const memberId = alexAndSamsConsent.recordingMemberId;
      const onAPhone: Meeting = {
        ...alexAndSamsMeeting,
        startedOn: { memberId, phoneId: alexsPhoneId },
      };
      const onAnOlderApp: Meeting = { ...jordanAndRileysMeeting, startedOn: { memberId } };
      await repository.add(onAPhone);
      await repository.add(onAnOlderApp);

      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(onAPhone);
      expect(await repository.inProgressFor(jordanAndRileysId)).toEqual(onAnOlderApp);
    });

    it("refuses a second Meeting in progress for a Household", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      const second = meeting("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f", alexAndSamsId, "2026-11-20T17:01:00.000Z");

      expect(await repository.add(second)).toEqual({ ok: false, error: "meeting-in-progress" });
      expect(await repository.allFor(alexAndSamsId)).toEqual([alexAndSamsMeeting]);
      expect(await repository.add(jordanAndRileysMeeting)).toEqual({ ok: true, value: undefined });
    });

    it("finds a Meeting by id only within its own Household", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual(alexAndSamsMeeting);
      expect(await repository.find(jordanAndRileysId, alexAndSamsMeeting.id)).toBeUndefined();
    });

    it("stores Consent on the Meeting, once", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      const first = await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      const second = await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, {
        ...alexAndSamsConsent,
        givenAt: new Date("2026-11-20T17:03:00.000Z"),
      });

      expect(first).toEqual({ ok: true, value: undefined });
      expect(second).toEqual({ ok: false, error: "consent-already-recorded" });
      const withConsent = { ...alexAndSamsMeeting, consent: alexAndSamsConsent };
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual(withConsent);
      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(withConsent);
      expect(await repository.allFor(alexAndSamsId)).toEqual([withConsent]);
    });

    it("keeps the starter's phone given with Consent, and forgets it once the recording is in or discarded", async () => {
      const startedOn = { memberId: alexAndSamsConsent.recordingMemberId };
      const consentedOnAPhone = async () => {
        const repository = await makeRepository();
        await repository.add({ ...alexAndSamsMeeting, startedOn });
        await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent, alexsPhoneId);
        const startedOnNow = async () => (await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.startedOn;
        expect(await startedOnNow()).toEqual({ ...startedOn, phoneId: alexsPhoneId });
        return { repository, startedOnNow };
      };

      const recorded = await consentedOnAPhone();
      expect((await storeUploaded(recorded.repository, alexAndSamsMeeting)).ok).toBe(true);
      expect(await recorded.startedOnNow()).toEqual(startedOn);

      const discarded = await consentedOnAPhone();
      expect((await discarded.repository.discardRecording(alexAndSamsId, alexAndSamsMeeting.id, 0)).ok).toBe(true);
      expect(await discarded.startedOnNow()).toEqual(startedOn);
    });

    describe("the starter's phone", () => {
      const startedOn = { memberId: alexAndSamsConsent.recordingMemberId };
      const started = async (phoneId?: PhoneId) => {
        const repository = await makeRepository();
        await repository.add({ ...alexAndSamsMeeting, startedOn: { ...startedOn, ...(phoneId ? { phoneId } : {}) } });
        const consent = (startersPhoneId?: PhoneId) =>
          repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent, startersPhoneId);
        const slot = (heldNumber: number, startersPhoneId?: PhoneId) =>
          repository.changeUploadSlot(alexAndSamsId, alexAndSamsMeeting.id, {
            heldNumber,
            until: new Date("2026-11-20T17:15:00.000Z"),
            recordingNumber: 1,
            ...(startersPhoneId ? { startersPhoneId } : {}),
          });
        const phoneNow = async () => (await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.startedOn?.phoneId;
        return { consent, slot, phoneNow };
      };

      it("is kept when an upload slot brings it", async () => {
        const { consent, slot, phoneNow } = await started();
        await consent();

        expect((await slot(0, alexsPhoneId)).ok).toBe(true);

        expect(await phoneNow()).toBe(alexsPhoneId);
      });

      it("isn't kept from an upload slot that was refused", async () => {
        const { consent, slot, phoneNow } = await started();
        await consent();
        await slot(0);

        expect((await slot(0, alexsPhoneId)).ok).toBe(false);

        expect(await phoneNow()).toBeUndefined();
      });

      it("stays the first one when an upload slot brings another, or none", async () => {
        const { consent, slot, phoneNow } = await started(alexsPhoneId);
        await consent();

        expect((await slot(0, alexsTabletId)).ok).toBe(true);
        expect((await slot(1)).ok).toBe(true);

        expect(await phoneNow()).toBe(alexsPhoneId);
      });

      it("stays the first one when Consent brings another", async () => {
        const { consent, phoneNow } = await started(alexsPhoneId);

        expect((await consent(alexsTabletId)).ok).toBe(true);

        expect(await phoneNow()).toBe(alexsPhoneId);
      });
    });

    it("doesn't store Consent on another Household's Meeting", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      await expect(
        repository.addConsent(jordanAndRileysId, alexAndSamsMeeting.id, alexAndSamsConsent),
      ).rejects.toThrow();
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.consent).toBeUndefined();
    });

    it("marks a Meeting uploaded, once, after which another can start", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);

      const first = await storeUploaded(repository, alexAndSamsMeeting);
      const second = await storeUploaded(repository, alexAndSamsMeeting);

      expect(first).toEqual({ ok: true, value: undefined });
      expect(second).toEqual({ ok: false, error: "meeting-not-in-progress" });
      const uploaded = { ...alexAndSamsMeeting, status: "uploaded", consent: alexAndSamsConsent, ...accepted };
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual(uploaded);
      expect(await repository.inProgressFor(alexAndSamsId)).toBeUndefined();
      expect(await repository.add(laterMeeting)).toEqual({ ok: true, value: undefined });
    });

    const threeHoursIn = new Date("2026-11-20T20:00:00.000Z");
    const endAlexAndSams = (repository: MeetingsRepository) =>
      repository.end(alexAndSamsId, alexAndSamsMeeting.id, threeHoursIn);
    const openSlot = (repository: MeetingsRepository, until: Date | undefined, heldNumber = 0, recordingNumber = 1) =>
      repository.changeUploadSlot(alexAndSamsId, alexAndSamsMeeting.id, { heldNumber, until, recordingNumber });
    const consentedAlone = async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      return repository;
    };

    it("ends a Meeting in progress, once, after which another can start", async () => {
      const repository = await consentedAlone();

      expect(await endAlexAndSams(repository)).toEqual({ ok: true, value: undefined });
      expect(await endAlexAndSams(repository)).toEqual({ ok: false, error: "not-endable" });
      const ended = { ...alexAndSamsMeeting, status: "ended", consent: alexAndSamsConsent };
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual(ended);
      expect(await repository.inProgressFor(alexAndSamsId)).toBeUndefined();
      expect(await repository.latestFor(alexAndSamsId)).toEqual(ended);
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([alexsRevealWithConsent]);
      expect(await repository.add(laterMeeting)).toEqual({ ok: true, value: undefined });
    });

    it("ends no Meeting already uploaded, and none of another Household's", async () => {
      const repository = await consentedAlone();

      expect(await repository.end(jordanAndRileysId, alexAndSamsMeeting.id, threeHoursIn)).toEqual({ ok: false, error: "not-endable" });
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status).toBe("in-progress");
      await storeUploaded(repository, alexAndSamsMeeting);
      expect(await endAlexAndSams(repository)).toEqual({ ok: false, error: "not-endable" });
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status).toBe("uploaded");
    });

    it("ends no Meeting while its upload slot is open", async () => {
      const repository = await consentedAlone();
      const slotUntil = new Date(threeHoursIn.getTime() + 1);

      expect(await openSlot(repository, slotUntil)).toEqual({ ok: true, value: undefined });
      expect(await endAlexAndSams(repository)).toEqual({ ok: false, error: "not-endable" });
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        consent: alexAndSamsConsent,
        uploadSlotUntil: slotUntil,
        uploadSlotNumber: 1,
        uploadRecordingNumber: 1,
      });
      expect((await repository.end(alexAndSamsId, alexAndSamsMeeting.id, slotUntil)).ok).toBe(true);
    });

    it("ends a Meeting whose open upload slot is the one said to be unused, and still takes that slot's upload", async () => {
      const repository = await consentedAlone();
      await openSlot(repository, new Date(threeHoursIn.getTime() + 1));
      const endWithUnused = (slot: number) => repository.end(alexAndSamsId, alexAndSamsMeeting.id, threeHoursIn, slot);

      for (const otherSlot of [0, 2]) expect(await endWithUnused(otherSlot)).toEqual({ ok: false, error: "not-endable" });
      expect((await endWithUnused(1)).ok).toBe(true);
      expect((await repository.markUploaded(alexAndSamsId, alexAndSamsMeeting.id, 1, [])).ok).toBe(true);
      expect(await endWithUnused(1)).toEqual({ ok: false, error: "not-endable" });
    });

    it("ends a Meeting six hours after it started, though its upload slot is open, and still takes that slot's upload", async () => {
      const repository = await consentedAlone();
      const sixHoursIn = new Date("2026-11-20T23:00:00.000Z");
      const slotUntil = new Date(sixHoursIn.getTime() + 1);
      const endAt = (now: Date) => repository.end(alexAndSamsId, alexAndSamsMeeting.id, now);
      await openSlot(repository, slotUntil);

      expect(await endAt(new Date(sixHoursIn.getTime() - 1))).toEqual({ ok: false, error: "not-endable" });
      expect((await endAt(sixHoursIn)).ok).toBe(true);
      expect((await repository.markUploaded(alexAndSamsId, alexAndSamsMeeting.id, 1, [])).ok).toBe(true);
    });

    it("changes an upload slot only for whoever holds the one stored, and takes only its holder's upload", async () => {
      const repository = await consentedAlone();
      const changed = { ok: false, error: "upload-slot-changed" };
      const markedFrom = (slotNumber: number) =>
        repository.markUploaded(alexAndSamsId, alexAndSamsMeeting.id, slotNumber, []);

      await openSlot(repository, threeHoursIn);
      expect(await openSlot(repository, threeHoursIn)).toEqual(changed);
      expect((await openSlot(repository, threeHoursIn, 1)).ok).toBe(true);
      expect(await openSlot(repository, undefined, 1)).toEqual(changed);
      expect(await markedFrom(1)).toEqual(changed);
      expect((await openSlot(repository, undefined, 2, 2)).ok).toBe(true);
      expect(await markedFrom(2)).toEqual(changed);
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        consent: alexAndSamsConsent,
        uploadSlotNumber: 3,
        uploadRecordingNumber: 2,
      });
    });

    it("gives an upload slot closed again a new number, so a request that saw it closed before changes nothing", async () => {
      const repository = await consentedAlone();
      expect((await openSlot(repository, undefined)).ok).toBe(true);
      expect((await openSlot(repository, undefined, 1)).ok).toBe(true);

      expect(await openSlot(repository, threeHoursIn, 1)).toEqual({ ok: false, error: "upload-slot-changed" });
      expect((await openSlot(repository, threeHoursIn, 2)).ok).toBe(true);
    });

    it("gives back a recording number of 0 as stored", async () => {
      const repository = await consentedAlone();

      expect((await openSlot(repository, undefined, 0, 0)).ok).toBe(true);
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        consent: alexAndSamsConsent,
        uploadSlotNumber: 1,
        uploadRecordingNumber: 0,
      });
    });

    it("opens an upload slot on a Meeting that ended with Consent, and none once it's uploaded", async () => {
      const repository = await consentedAlone();
      await endAlexAndSams(repository);

      expect((await openSlot(repository, threeHoursIn)).ok).toBe(true);
      await storeUploaded(repository, alexAndSamsMeeting);
      expect(await openSlot(repository, threeHoursIn)).toEqual({ ok: false, error: "upload-slot-changed" });
    });

    it("marks a Meeting that ended with Consent uploaded beside the one now in progress, which stays the latest", async () => {
      const repository = await consentedAlone();
      await endAlexAndSams(repository);
      await repository.add(laterMeeting);

      expect((await storeUploaded(repository, alexAndSamsMeeting)).ok).toBe(true);
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status).toBe("uploaded");
      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(laterMeeting);
      expect(await repository.latestFor(alexAndSamsId)).toEqual(laterMeeting);
    });

    it("takes no Consent, upload slot, upload or processing for a Meeting that ended without Consent", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await endAlexAndSams(repository);
      const refused = { ok: false, error: "meeting-not-in-progress" };

      expect(await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent)).toEqual(refused);
      expect((await openSlot(repository, threeHoursIn)).ok).toBe(false);
      expect(await storeUploaded(repository, alexAndSamsMeeting)).toEqual(refused);
      expect((await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease)).ok).toBe(false);
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({ ...alexAndSamsMeeting, status: "ended" });
    });

    it("ends a Meeting whose recording was discarded, for whoever holds its upload slot, and takes nothing more for it", async () => {
      const repository = await consentedAlone();
      const discardFrom = (slotNumber: number) => repository.discardRecording(alexAndSamsId, alexAndSamsMeeting.id, slotNumber);
      const slotChanged = { ok: false, error: "upload-slot-changed" };
      await openSlot(repository, threeHoursIn);

      expect(await discardFrom(0)).toEqual(slotChanged);
      expect(await repository.discardRecording(jordanAndRileysId, alexAndSamsMeeting.id, 1)).toEqual(slotChanged);
      expect((await discardFrom(1)).ok).toBe(true);

      expect(await openSlot(repository, threeHoursIn, 2)).toEqual(slotChanged);
      expect(await repository.markUploaded(alexAndSamsId, alexAndSamsMeeting.id, 2, [])).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect(await discardFrom(2)).toEqual(slotChanged);
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "ended",
        consent: alexAndSamsConsent,
        uploadSlotNumber: 2,
        uploadRecordingNumber: 1,
        recordingDiscarded: true,
      });
      expect((await repository.add(laterMeeting)).ok).toBe(true);
    });

    it("either discards a recording or takes it when both come at once", async () => {
      const repository = await consentedAlone();
      await openSlot(repository, threeHoursIn);

      const [discarded, taken] = await Promise.all([
        repository.discardRecording(alexAndSamsId, alexAndSamsMeeting.id, 1),
        repository.markUploaded(alexAndSamsId, alexAndSamsMeeting.id, 1, []),
      ]);

      expect(discarded.ok).not.toBe(taken.ok);
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status).toBe(taken.ok ? "uploaded" : "ended");
    });

    it("keeps the upload when an ending races its confirm", async () => {
      const repository = await consentedAlone();

      const [, marked] = await Promise.all([
        endAlexAndSams(repository),
        storeUploaded(repository, alexAndSamsMeeting),
      ]);

      expect(marked.ok).toBe(true);
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toMatchObject({ status: "uploaded", ...accepted });
    });

    it("ends a Meeting once when two endings race, and leaves at most one in progress when starts race them", async () => {
      const repository = await consentedAlone();

      const [one, other, ...starts] = await Promise.all([
        endAlexAndSams(repository),
        endAlexAndSams(repository),
        repository.add(laterMeeting),
        repository.add(latestMeeting),
      ]);

      expect([one, other].filter(({ ok }) => ok)).toHaveLength(1);
      const inProgress = (await repository.allFor(alexAndSamsId)).filter(({ status }) => status === "in-progress");
      expect(inProgress).toHaveLength(starts.filter(({ ok }) => ok).length);
      expect(inProgress.length).toBeLessThanOrEqual(1);
    });

    const spent: readonly MeetingStatus[] = ["uploaded", "processing", "summarized"];
    const twoAwaitingTheirRecordings = async () => {
      const repository = await consentedAlone();
      await endAlexAndSams(repository);
      await repository.add(laterMeeting);
      return repository;
    };

    it("marks no Meeting uploaded while another of the Household's is in a status that bars it", async () => {
      const repository = await twoAwaitingTheirRecordings();
      await repository.add(jordanAndRileysMeeting);
      await storeUploaded(repository, jordanAndRileysMeeting);

      expect((await storeUploaded(repository, laterMeeting, spent)).ok).toBe(true);
      expect(await storeUploaded(repository, alexAndSamsMeeting, spent)).toEqual({ ok: false, error: "no-entitlement" });
      expect(await storeUploaded(repository, laterMeeting, spent)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status).toBe("ended");
      expect((await storeUploaded(repository, alexAndSamsMeeting)).ok).toBe(true);
    });

    it("marks one of two Meetings uploaded when both are confirmed at once and either bars the other", async () => {
      const repository = await twoAwaitingTheirRecordings();

      const marked = await Promise.all(
        [alexAndSamsMeeting, laterMeeting].map((awaiting) => storeUploaded(repository, awaiting, spent)),
      );

      expect(marked.filter(({ ok }) => ok)).toHaveLength(1);
      expect((await repository.allFor(alexAndSamsId)).filter(({ status }) => status === "uploaded")).toHaveLength(1);
    });

    it("lets one of a retry and a confirm at once through when either bars the other", async () => {
      const repository = await twoAwaitingTheirRecordings();
      await storeUploaded(repository, alexAndSamsMeeting);
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "failed", reason: "analysis-failed" });

      const [marked, retried] = await Promise.all([
        storeUploaded(repository, laterMeeting, spent),
        repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, spent),
      ]);

      expect([retried, marked]).toContainEqual({ ok: false, error: "no-entitlement" });
      expect([retried, marked]).toContainEqual({ ok: true, value: undefined });
    });

    it("doesn't mark another Household's Meeting uploaded", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      await expect(storeUploaded(repository, { ...alexAndSamsMeeting, householdId: jordanAndRileysId })).rejects.toThrow();
      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(alexAndSamsMeeting);
    });

    it("stores no Consent on a Meeting that's no longer in progress", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await storeUploaded(repository, alexAndSamsMeeting);

      expect(await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent)).toEqual({
        ok: false,
        error: "meeting-not-in-progress",
      });
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.consent).toBeUndefined();
    });

    it("finds the Household's latest Meeting, in progress or not, and only its own", async () => {
      const repository = await makeRepository();
      expect(await repository.latestFor(alexAndSamsId)).toBeUndefined();
      await repository.add(alexAndSamsMeeting);
      await repository.add(jordanAndRileysMeeting);

      expect(await repository.latestFor(alexAndSamsId)).toEqual(alexAndSamsMeeting);
      await storeUploaded(repository, alexAndSamsMeeting);
      expect(await repository.latestFor(alexAndSamsId)).toEqual({ ...alexAndSamsMeeting, status: "uploaded", ...accepted });
      await repository.add(laterMeeting);
      expect(await repository.latestFor(alexAndSamsId)).toEqual(laterMeeting);
    });

    it("records with Consent the Recording Member's Reveal alone, and finds each Member's latest, only for its own Household", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.add(jordanAndRileysMeeting);
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([]);

      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      await storeUploaded(repository, alexAndSamsMeeting);
      await repository.add(laterMeeting);
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([alexsRevealWithConsent]);
      expect(await repository.latestRevealsFor(jordanAndRileysId)).toEqual([]);

      const laterConsent = { ...alexAndSamsConsent, givenAt: new Date("2026-11-27T17:02:00.000Z") };
      await repository.addConsent(alexAndSamsId, laterMeeting.id, laterConsent);
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([{ memberId: alexId, givenAt: laterConsent.givenAt }]);
    });

    it("records another Member's own Reveal while the Meeting is in progress, moving it forward and never back, and none once it is over", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      const samsAt = (at: string) => ({ memberId: samId, givenAt: new Date(at) });
      const samsReveal = samsAt("2026-11-20T17:20:00.000Z");

      expect(await repository.addReveal(alexAndSamsId, alexAndSamsMeeting.id, samsAt("2026-11-20T17:10:00.000Z"))).toEqual({ ok: true, value: undefined });
      expect(await repository.addReveal(alexAndSamsId, alexAndSamsMeeting.id, samsReveal)).toEqual({ ok: true, value: undefined });
      expect(await repository.addReveal(alexAndSamsId, alexAndSamsMeeting.id, samsAt("2026-11-20T17:15:00.000Z"))).toEqual({ ok: true, value: undefined });
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([alexsRevealWithConsent, samsReveal]);

      await storeUploaded(repository, alexAndSamsMeeting);
      const afterTheEnd = { memberId: samId, givenAt: new Date("2026-11-27T19:00:00.000Z") };
      expect(await repository.addReveal(alexAndSamsId, alexAndSamsMeeting.id, afterTheEnd)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([alexsRevealWithConsent, samsReveal]);
    });

    it("records no first Reveal once the Meeting is over", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await storeUploaded(repository, alexAndSamsMeeting);

      const afterTheEnd = { memberId: samId, givenAt: new Date("2026-11-27T19:00:00.000Z") };
      expect(await repository.addReveal(alexAndSamsId, alexAndSamsMeeting.id, afterTheEnd)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([]);
    });

    it("keeps a Reveal once its Meeting has failed", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);

      expect((await storeFailed(repository, alexAndSamsMeeting)).ok).toBe(true);

      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([alexsRevealWithConsent]);
    });

    const uploaded = async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await storeUploaded(repository, alexAndSamsMeeting);
      return repository;
    };
    const statusOf = async (repository: MeetingsRepository) =>
      (await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.status;

    it("starts processing an uploaded Meeting once, so a second start is refused", async () => {
      const repository = await uploaded();

      const first = await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      const second = await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      expect(first).toEqual({ ok: true, value: undefined });
      expect(second).toEqual({ ok: false, error: "not-awaiting-processing" });
      expect(await statusOf(repository)).toBe("processing");
    });

    it("starts processing once when two runs start it at the same time", async () => {
      const repository = await uploaded();

      const starts = await Promise.all([
        repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease),
        repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease),
      ]);

      expect(starts.filter(({ ok }) => ok)).toHaveLength(1);
      expect(await statusOf(repository)).toBe("processing");
    });

    it("starts processing no Meeting still in progress, and none of another Household's", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      expect(await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease)).toEqual({
        ok: false,
        error: "not-awaiting-processing",
      });
      expect(await repository.startProcessing(jordanAndRileysId, alexAndSamsMeeting.id, lease)).toEqual({
        ok: false,
        error: "not-awaiting-processing",
      });
      expect(await statusOf(repository)).toBe("in-progress");
    });

    it("ends processing as summarized, after which it can't start again", async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      expect(await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "summarized" })).toEqual({
        ok: true,
        value: undefined,
      });
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "summarized",
        ...accepted,
        processingAttempts: 1,
      });
      expect((await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease)).ok).toBe(false);
    });

    it("ends processing as failed, with its reason", async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, {
        status: "failed",
        reason: "transcription-failed",
      });

      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "failed",
        ...accepted,
        failureReason: "transcription-failed",
        processingAttempts: 1,
      });
    });

    it.each(ProcessingFailureReason.options)("ends processing as failed with the reason %s", async (reason) => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "failed", reason });

      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.failureReason).toBe(reason);
    });

    const failed = async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, {
        status: "failed",
        reason: "transcription-unavailable",
      });
      return repository;
    };

    it("retries a failed Meeting as uploaded, with no reason and its audio's slot", async () => {
      const repository = await failed();

      expect(await repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, [])).toEqual({
        ok: true,
        value: undefined,
      });
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "uploaded",
        ...accepted,
        processingAttempts: 1,
      });
    });

    it("retries a failed Meeting once when two retries come at the same time", async () => {
      const repository = await failed();

      const retries = await Promise.all([
        repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, []),
        repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, []),
      ]);

      expect(retries.filter(({ ok }) => ok)).toHaveLength(1);
      expect(await statusOf(repository)).toBe("uploaded");
    });

    it("retries only a failed Meeting, and none of another Household's", async () => {
      const repository = await failed();

      expect(await repository.retryProcessing(jordanAndRileysId, alexAndSamsMeeting.id, [])).toEqual({
        ok: false,
        error: "not-failed",
      });
      await repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, []);
      expect(await repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, [])).toEqual({
        ok: false,
        error: "not-failed",
      });
    });

    it("summarizes a retried Meeting with no failure reason left", async () => {
      const repository = await failed();
      await repository.retryProcessing(alexAndSamsId, alexAndSamsMeeting.id, []);
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "summarized" });

      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "summarized",
        ...accepted,
        processingAttempts: 2,
      });
    });

    const leaseRunOut = processingLease(lease.until);

    it("holds an uploaded Meeting under the lease it's started with", async () => {
      const repository = await uploaded();

      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);

      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.processingLeaseUntil).toEqual(lease.until);
    });

    it("starts processing again once the lease has run out, and not before", async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      const beforeItRunsOut = processingLease(new Date(lease.until.getTime() - 1));

      const early = await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, beforeItRunsOut);
      const reclaimed = await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, leaseRunOut);

      expect(early).toEqual({ ok: false, error: "not-awaiting-processing" });
      expect(reclaimed).toEqual({ ok: true, value: undefined });
      expect((await repository.find(alexAndSamsId, alexAndSamsMeeting.id))?.processingLeaseUntil).toEqual(
        leaseRunOut.until,
      );
    });

    it("ends processing only for the run whose lease holds it", async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, leaseRunOut);

      const byTheEarlierRun = await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, {
        status: "summarized",
      });
      const byTheLaterRun = await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, leaseRunOut, {
        status: "failed",
        reason: "analysis-failed",
      });

      expect(byTheEarlierRun).toEqual({ ok: false, error: "not-processing" });
      expect(byTheLaterRun).toEqual({ ok: true, value: undefined });
      expect(await repository.find(alexAndSamsId, alexAndSamsMeeting.id)).toEqual({
        ...alexAndSamsMeeting,
        status: "failed",
        ...accepted,
        failureReason: "analysis-failed",
        processingAttempts: 2,
      });
    });

    it("ends processing only for a Meeting in processing", async () => {
      const repository = await uploaded();

      expect(await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "summarized" })).toEqual({
        ok: false,
        error: "not-processing",
      });
      expect(await repository.endProcessing(jordanAndRileysId, alexAndSamsMeeting.id, lease, { status: "summarized" })).toEqual({
        ok: false,
        error: "not-processing",
      });
      expect(await statusOf(repository)).toBe("uploaded");
    });

    const theNextNight = new Date("2026-11-21T00:00:00.000Z");
    const uploadedBoth = async () => {
      const repository = await makeRepository();
      for (const stored of [alexAndSamsMeeting, jordanAndRileysMeeting]) {
        await repository.add(stored);
        await storeUploaded(repository, stored);
      }
      return repository;
    };

    it("lists every Household's stalled Meetings, oldest first, up to a limit", async () => {
      const repository = await uploadedBoth();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      await repository.add(laterMeeting);

      const stalled = await repository.stalledProcessing(theNextNight, 10);
      const oldestOnly = await repository.stalledProcessing(theNextNight, 1);

      expect(stalled.map(({ id, status }) => ({ id, status }))).toEqual([
        { id: jordanAndRileysMeeting.id, status: "uploaded" },
        { id: alexAndSamsMeeting.id, status: "processing" },
      ]);
      expect(oldestOnly.map(({ id }) => id)).toEqual([jordanAndRileysMeeting.id]);
    });

    it("leaves out older Meetings that can't be reclaimed, so they take no place in the batch", async () => {
      const repository = await uploadedBoth();
      await repository.startProcessing(jordanAndRileysId, jordanAndRileysMeeting.id, processingLease(theNextNight));

      const stalled = await repository.stalledProcessing(theNextNight, 1);

      expect(stalled.map(({ id }) => id)).toEqual([alexAndSamsMeeting.id]);
    });

    it("lists no Meeting uploaded too recently for its job to be lost", async () => {
      const repository = await uploadedBoth();

      expect(await repository.stalledProcessing(alexAndSamsMeeting.startedAt, 10)).toEqual([]);
    });

    it("lists no Meeting once processing has ended", async () => {
      const repository = await uploaded();
      await repository.startProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease);
      await repository.endProcessing(alexAndSamsId, alexAndSamsMeeting.id, lease, { status: "summarized" });

      expect(await repository.stalledProcessing(theNextNight, 10)).toEqual([]);
    });

    it("counts the Household's Meetings with Consent started since a time, ended ones too, and only its own", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      await storeUploaded(repository, alexAndSamsMeeting);
      await repository.add(laterMeeting);
      await repository.addConsent(alexAndSamsId, laterMeeting.id, alexAndSamsConsent);
      expect((await repository.end(alexAndSamsId, laterMeeting.id, laterMeeting.startedAt)).ok).toBe(true);
      await repository.add(latestMeeting);
      await repository.add(jordanAndRileysMeeting);
      await repository.addConsent(jordanAndRileysId, jordanAndRileysMeeting.id, alexAndSamsConsent);

      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since: jordanAndRileysMeeting.startedAt })).toBe(2);
      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since: alexAndSamsMeeting.startedAt })).toBe(2);
      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since: laterMeeting.startedAt })).toBe(1);
      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since: new Date("2026-11-28T00:00:00.000Z") })).toBe(0);
    });

    it("doesn't count a Meeting whose recording was discarded", async () => {
      const repository = await consentedAlone();
      await repository.discardRecording(alexAndSamsId, alexAndSamsMeeting.id, 0);

      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since: alexAndSamsMeeting.startedAt })).toBe(0);
    });

    it("counts only the Meetings with Consent started at or before a time, when given one", async () => {
      const repository = await makeRepository();
      for (const each of [alexAndSamsMeeting, laterMeeting]) {
        await repository.add(each);
        await repository.addConsent(alexAndSamsId, each.id, alexAndSamsConsent);
        await repository.end(alexAndSamsId, each.id, each.startedAt);
      }
      const since = alexAndSamsMeeting.startedAt;

      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since, upTo: since })).toBe(1);
      expect(await repository.countTowardsTheDailyLimit(alexAndSamsId, { since, upTo: laterMeeting.startedAt })).toBe(2);
    });

    it("finds a page of the Household's Meetings in the statuses asked for, newest first, before a start", async () => {
      const repository = await makeRepository();
      for (const earlier of [alexAndSamsMeeting, laterMeeting]) {
        await repository.add(earlier);
        await storeUploaded(repository, earlier);
      }
      await repository.add(latestMeeting);
      await repository.add(jordanAndRileysMeeting);
      const idsFound = async (query: Parameters<MeetingsRepository["newestPageFor"]>[1]) =>
        (await repository.newestPageFor(alexAndSamsId, query)).map(({ id }) => id);

      expect(await idsFound({ statuses: ["uploaded"], limit: 10 })).toEqual([laterMeeting.id, alexAndSamsMeeting.id]);
      expect(await idsFound({ statuses: ["uploaded"], limit: 1 })).toEqual([laterMeeting.id]);
      expect(await idsFound({ statuses: ["uploaded"], before: laterMeeting.startedAt, limit: 10 })).toEqual([
        alexAndSamsMeeting.id,
      ]);
      expect(await idsFound({ statuses: ["uploaded", "in-progress"], limit: 10 })).toEqual([
        latestMeeting.id,
        laterMeeting.id,
        alexAndSamsMeeting.id,
      ]);
      expect(await idsFound({ statuses: [], limit: 10 })).toEqual([]);
    });

    it("deletes a Household's Meetings and Reveals, again without complaint, and no other's", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.addConsent(alexAndSamsId, alexAndSamsMeeting.id, alexAndSamsConsent);
      await repository.add(jordanAndRileysMeeting);

      await repository.deleteFor(alexAndSamsId);
      await repository.deleteFor(alexAndSamsId);

      expect(await repository.allFor(alexAndSamsId)).toEqual([]);
      expect(await repository.latestRevealsFor(alexAndSamsId)).toEqual([]);
      expect(await repository.allFor(jordanAndRileysId)).toEqual([jordanAndRileysMeeting]);
    });
  });
};
