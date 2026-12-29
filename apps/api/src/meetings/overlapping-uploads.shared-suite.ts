import type { MeetingErrors, MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { AudioStore } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam, alexIdentity as alex } from "../testing/households";
import { alexsPhoneId as phone, alexsTabletId as tablet } from "../testing/phones";
import { recording } from "../testing/recording";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeAudioSweep } from "./audio-sweep";
import { processingLease, uploadSlotOf } from "./core";
import type { MeetingsRepository } from "./ports";
import { makeMeetings, type MeetingsDeps } from "./shell";

type Repositories = {
  readonly meetingsRepository: MeetingsRepository;
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity" | "existingHouseholdIds">;
};

const THREE_HOURS_MS = 3 * 60 * 60_000;

const until = () => {
  let happen = () => {};
  const happened = new Promise<void>((resolve) => {
    happen = resolve;
  });
  return { happen, happened };
};

const newerRecording = new Uint8Array([...recording, 0x01]);

const heldBackDeletes = () => {
  const deleting = until();
  const landing = until();
  const late = (land: AudioStore["deleteEarlier"]): AudioStore["deleteEarlier"] => async (audio) => {
    deleting.happen();
    await landing.happened;
    await land(audio);
  };
  return { deleting, landing, late };
};

export const describeOverlappingUploads = (name: string, makeRepositories: () => Promise<Repositories>) => {
  describe(`a Meeting's overlapping uploads, for a Household with no subscription: ${name}`, () => {
    const setUp = async () => {
      const { meetingsRepository, householdsRepository } = await makeRepositories();
      const clock = makeFakeClock(new Date("2026-11-20T17:00:00Z"));
      const audioStore = makeFakeAudioStore(clock);
      const entitlementProvider = makeFakeEntitlementProvider();
      const idGenerator = makeFakeIdGenerator();
      const meetingsWith = (changed: Partial<MeetingsDeps>) =>
        makeMeetings({
          householdsRepository,
          meetingsRepository,
          audioStore,
          workQueue: makeIdleWorkQueue(),
          entitlementProvider,
          idGenerator,
          clock,
          ...changed,
        });
      const meetings = meetingsWith({});
      const receive = (slot: Awaited<ReturnType<typeof meetings.requestUploadSlotFor>>, audio = recording) => {
        if (!slot.ok) throw new Error(slot.error);
        expect(audioStore.receive(slot.value, audio)).toBe("stored");
        return slot.value;
      };
      const upload = async (meetingId: MeetingId, audio = recording) => {
        clock.set(new Date(clock.now().getTime() + 60_000));
        return receive(await meetings.requestUploadSlotFor(alex, meetingId), audio);
      };
      const agreed = async () => {
        const started = await meetings.startUnscheduledMeetingFor(alex);
        if (!started.ok) throw new Error(started.error);
        const { id } = started.value.meeting;
        await meetings.recordConsentFor(alex, id);
        return id;
      };
      const uploaded = async () => {
        const id = await agreed();
        await upload(id);
        clock.set(new Date(clock.now().getTime() + THREE_HOURS_MS));
        return id;
      };
      const mine = await uploaded();
      const free = await uploaded();
      const takeTheFreePlace = async () => expect((await meetings.confirmUploadFor(alex, free)).ok).toBe(true);

      return {
        meetings,
        meetingsRepository,
        audioStore,
        entitlementProvider,
        meetingsWith,
        sweepWith: (changed: Partial<MeetingsRepository>) =>
          makeAudioSweep({ audioStore, householdsRepository, meetingsRepository: { ...meetingsRepository, ...changed }, clock }).sweepUnusedAudio(),
        aDayAndAnHourPasses: () => clock.set(new Date(clock.now().getTime() + 25 * 60 * 60_000)),
        clock,
        receive,
        upload,
        agreed,
        mine,
        takeTheFreePlace,
        refusedWithItsAudioLeft: async () => {
          await takeTheFreePlace();
          const failing = meetingsWith({ audioStore: { ...audioStore, deleteEarlier: () => Promise.reject(new Error("The Audio store is unreachable")) } });
          await expect(failing.confirmUploadFor(alex, mine)).rejects.toThrow("unreachable");
        },
        openTheFreePlace: async () => {
          const lease = processingLease(clock.now());
          await meetingsRepository.startProcessing(alexAndSam.id, free, lease);
          await meetingsRepository.endProcessing(alexAndSam.id, free, lease, { status: "failed", reason: "analysis-failed" });
        },
        storedAudio: async (meetingId = mine) => {
          const stored = await meetingsRepository.find(alexAndSam.id, meetingId);
          return { status: stored?.status, audio: stored?.status === "uploaded" ? await audioStore.get(uploadSlotOf(stored)) : undefined };
        },
      };
    };
    const uploadedWithItsAudio = { status: "uploaded", audio: recording };

    it("settles on one phone when two of a Member's ask for a slot at once, for a Meeting that has none stored", async () => {
      const { meetings, agreed } = await setUp();
      const meetingId = await agreed();
      const slotFor = (phoneId: typeof phone) => meetings.requestUploadSlotFor(alex, meetingId, phoneId);

      const answers = await Promise.all([slotFor(phone), slotFor(tablet)]);

      const refused = { ok: false, error: "not-recording-phone" };
      expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
      expect(answers).toContainEqual(refused);
      const [holder, other] = answers[0].ok ? [phone, tablet] : [tablet, phone];
      expect((await slotFor(holder)).ok).toBe(true);
      expect(await slotFor(other)).toEqual(refused);
    });

    it("opens one slot when two requests that follow the same one arrive at once", async () => {
      const { meetings, agreed } = await setUp();
      const meetingId = await agreed();

      const answers = await Promise.all([1, 2].map(() => meetings.requestUploadSlotFor(alex, meetingId, phone, { after: 0 })));

      expect(answers.filter(({ ok }) => ok)).toMatchObject([{ value: { slotNumber: 1 } }]);
      expect(answers.filter(({ ok }) => !ok)).toEqual([{ ok: false, error: "upload-slot-changed" }]);
    });

    it("keeps a recording accepted after a refused confirm, whose deletes land late", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, mine } = test;
      const { deleting, landing, late } = heldBackDeletes();
      const refusing = test.meetingsWith({
        audioStore: { ...audioStore, deleteEarlier: late(audioStore.deleteEarlier) },
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            await test.takeTheFreePlace();
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      const refused = refusing.confirmUploadFor(alex, mine);
      await deleting.happened;
      await test.openTheFreePlace();
      await test.upload(mine);
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
      landing.happen();

      expect(await refused).toEqual({ ok: false, error: "no-entitlement" });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("takes no recording whose audio another confirm was refused and deleted, and takes it once uploaded again", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, mine } = test;
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            await test.takeTheFreePlace();
            expect(await meetings.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "no-entitlement" });
            await test.openTheFreePlace();
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      expect(await overtaken.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "audio-not-uploaded" });
      expect(await test.storedAudio()).toEqual({ status: "ended", audio: undefined });
      await test.upload(mine);
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("keeps a recording accepted while the subscription lapses during a repeat of its confirm", async () => {
      const test = await setUp();
      const { meetings, entitlementProvider, mine } = test;
      await test.takeTheFreePlace();
      entitlementProvider.subscribe(alexAndSam.id);
      const repeating = test.meetingsWith({
        entitlementProvider: {
          ...entitlementProvider,
          subscriptionStatusOf: async (householdId) => {
            expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
            entitlementProvider.lapse(householdId);
            return entitlementProvider.subscriptionStatusOf(householdId);
          },
        },
      });

      expect(await repeating.confirmUploadFor(alex, mine)).toMatchObject({ ok: true, value: { status: "uploaded" } });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("takes no recording whose audio a new slot cleared during its confirm, and takes the new slot's", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, mine } = test;
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            await test.upload(mine);
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      expect(await overtaken.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "audio-not-uploaded" });
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("takes no recording through an earlier slot while a new one's delete of the kept audio is under way", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, clock, mine } = test;
      const { deleting, landing, late } = heldBackDeletes();
      const clearing = test.meetingsWith({ audioStore: { ...audioStore, deleteEarlier: late(audioStore.deleteEarlier) } });
      const earlierSlot = await test.upload(mine);
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            clock.set(new Date(clock.now().getTime() + 60_000));
            const nextSlot = clearing.requestUploadSlotFor(alex, mine);
            await deleting.happened;
            expect(audioStore.receive(earlierSlot, recording)).toBe("stored");
            expect(await meetings.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "audio-not-uploaded" });
            landing.happen();
            expect((await nextSlot).ok).toBe(true);
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      expect(await overtaken.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "audio-not-uploaded" });
      expect(await test.storedAudio()).toEqual({ status: "ended", audio: undefined });
    });

    it.each(["a refused confirm", "another slot request"] as const)(
      "keeps a recording uploaded through a slot that stalled before it opened, when %s has a delete on its way",
      async (deleter) => {
        const test = await setUp();
        const { meetings, meetingsRepository, audioStore } = test;
        const late = await test.agreed();
        const stalling = until();
        const opening = until();
        const stalled = test.meetingsWith({
          meetingsRepository: {
            ...meetingsRepository,
            changeUploadSlot: async (...change) => {
              stalling.happen();
              await opening.happened;
              return meetingsRepository.changeUploadSlot(...change);
            },
          },
        });
        const deletes = heldBackDeletes();
        const deleting = test.meetingsWith({ audioStore: { ...audioStore, deleteEarlier: deletes.late(audioStore.deleteEarlier) } });
        const confirming = test.meetingsWith({
          audioStore: { ...audioStore, deleteEarlier: deletes.late(audioStore.deleteEarlier) },
          meetingsRepository: {
            ...meetingsRepository,
            markUploaded: async (...marking) => {
              if (deleter === "a refused confirm") {
                await test.takeTheFreePlace();
              } else {
                overlapping.push(deleting.requestUploadSlotFor(alex, late));
                await deletes.deleting.happened;
              }
              return meetingsRepository.markUploaded(...marking);
            },
          },
        });
        const overlapping: Promise<unknown>[] = [];

        const stalledSlot = stalled.requestUploadSlotFor(alex, late);
        await stalling.happened;
        await test.upload(late);
        overlapping.push(confirming.confirmUploadFor(alex, late));
        await deletes.deleting.happened;
        if (deleter === "a refused confirm") await test.openTheFreePlace();
        opening.happen();
        test.receive(await stalledSlot, newerRecording);
        expect((await meetings.confirmUploadFor(alex, late)).ok).toBe(true);
        deletes.landing.happen();
        await Promise.all(overlapping);

        expect(await test.storedAudio(late)).toEqual({ status: "uploaded", audio: newerRecording });
      },
    );

    const slowCopy = async (test: Awaited<ReturnType<typeof setUp>>, refusal: MeetingErrors["confirmUpload"]) => {
      const { audioStore, mine } = test;
      const copying = until();
      const landing = until();
      const slow = test.meetingsWith({
        audioStore: {
          ...audioStore,
          keep: async (...keeping) => {
            copying.happen();
            await landing.happened;
            return audioStore.keep(...keeping);
          },
        },
      });
      const lookingBeforeTheCopyLands = test.meetingsWith({
        audioStore: {
          ...audioStore,
          deleteEarlier: async () => {
            landing.happen();
            expect(await confirmed).toEqual({ ok: false, error: refusal });
          },
        },
      });
      const confirmed = slow.confirmUploadFor(alex, mine);
      await copying.happened;
      return lookingBeforeTheCopyLands;
    };

    it("takes the new slot's recording, though a slow confirm keeps an older one just after the new slot looked, and keeps no older copy", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, mine } = test;
      const older = await meetingsRepository.find(alexAndSam.id, mine);
      if (!older) throw new Error("The Meeting wasn't stored");
      const lookingBeforeTheCopyLands = await slowCopy(test, "audio-not-uploaded");

      test.clock.set(new Date(test.clock.now().getTime() + 60_000));
      test.receive(await lookingBeforeTheCopyLands.requestUploadSlotFor(alex, mine), newerRecording);
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);

      expect(await test.storedAudio()).toEqual({ status: "uploaded", audio: newerRecording });
      expect(await audioStore.get(uploadSlotOf(older))).toBeUndefined();
    });

    it("keeps no audio of a discarded recording that a slow confirm copies just after the discard looked", async () => {
      const test = await setUp();
      const { audioStore, mine } = test;
      const { slotNumber } = await test.upload(mine);
      const lookingBeforeTheCopyLands = await slowCopy(test, "recording-discarded");

      expect((await lookingBeforeTheCopyLands.discardRecordingFor(alex, mine, slotNumber)).ok).toBe(true);

      expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
      expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
    });

    it("keeps a recording uploaded through a newer slot when the older one's is discarded late", async () => {
      const test = await setUp();
      const { meetings, mine } = test;
      const older = await meetings.requestUploadSlotFor(alex, mine);
      if (!older.ok) throw new Error(older.error);
      await test.upload(mine);

      expect(await meetings.discardRecordingFor(alex, mine, older.value.slotNumber)).toEqual({ ok: false, error: "upload-slot-changed" });
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("takes no recording discarded while its confirm is under way, and keeps none of its audio", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, mine } = test;
      const { slotNumber } = await test.upload(mine);
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            expect((await meetings.discardRecordingFor(alex, mine, slotNumber)).ok).toBe(true);
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      expect(await overtaken.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "recording-discarded" });
      expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
      expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
    });

    it("keeps a recording accepted just before the daily sweep would close its slot", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, mine } = test;
      test.aDayAndAnHourPasses();

      const report = await test.sweepWith({
        changeUploadSlot: async (...change) => {
          await meetings.confirmUploadFor(alex, mine);
          return meetingsRepository.changeUploadSlot(...change);
        },
      });

      expect(report).toMatchObject({ meetingsCleared: 1, failed: 0 });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("keeps a recording accepted just before the daily sweep deletes its Meeting's earlier audio", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, entitlementProvider, mine } = test;
      await test.refusedWithItsAudioLeft();

      const report = await test.sweepWith({
        find: async (householdId, meetingId) => {
          const asFirstRead = await meetingsRepository.find(householdId, meetingId);
          if (meetingId === mine) {
            entitlementProvider.subscribe(alexAndSam.id);
            await test.upload(mine);
            expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
          }
          return asFirstRead;
        },
      });

      expect(report).toMatchObject({ meetingsCleared: 1, failed: 0 });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("takes no recording whose audio the daily sweep deleted during its confirm, and takes it once uploaded again", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, mine } = test;
      test.aDayAndAnHourPasses();
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          markUploaded: async (...marking) => {
            await test.sweepWith({});
            return meetingsRepository.markUploaded(...marking);
          },
        },
      });

      expect(await overtaken.confirmUploadFor(alex, mine)).toEqual({ ok: false, error: "audio-not-uploaded" });
      expect(audioStore.keptAudioOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
      await test.upload(mine);
      expect((await meetings.confirmUploadFor(alex, mine)).ok).toBe(true);
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });

    it("deletes in the daily sweep a refused recording's audio that its refusal couldn't delete", async () => {
      const test = await setUp();
      const { audioStore, mine } = test;
      const mineHeld = { householdId: alexAndSam.id, meetingId: mine };
      await test.refusedWithItsAudioLeft();
      expect(audioStore.uploadOf(mineHeld)).toBeDefined();

      expect(await test.sweepWith({})).toMatchObject({ meetingsCleared: 1, failed: 0 });

      expect(audioStore.uploadOf(mineHeld)).toBeUndefined();
    });

    it("deletes in the daily sweep an upload that reached storage after its Meeting was discarded", async () => {
      const test = await setUp();
      const { meetings, audioStore, mine } = test;
      const slot = await test.upload(mine);
      expect((await meetings.discardRecordingFor(alex, mine, slot.slotNumber)).ok).toBe(true);
      expect(audioStore.receive(slot, recording)).toBe("stored");

      expect(await test.sweepWith({})).toMatchObject({ meetingsCleared: 1, failed: 0 });

      expect(audioStore.uploadOf({ householdId: alexAndSam.id, meetingId: mine })).toBeUndefined();
    });

    it("keeps a recording accepted just before a new slot would clear it", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, mine } = test;
      const overtaken = test.meetingsWith({
        meetingsRepository: {
          ...meetingsRepository,
          changeUploadSlot: async (...change) => {
            await meetings.confirmUploadFor(alex, mine);
            return meetingsRepository.changeUploadSlot(...change);
          },
        },
      });

      expect(await overtaken.requestUploadSlotFor(alex, mine)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });
  });
};
