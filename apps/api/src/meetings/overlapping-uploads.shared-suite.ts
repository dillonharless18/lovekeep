import type { MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { AudioStore } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam, alexIdentity as alex } from "../testing/households";
import { recording } from "../testing/recording";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { processingLease } from "./core";
import type { MeetingsRepository } from "./ports";
import { makeMeetings, type MeetingsDeps } from "./shell";

type Repositories = {
  readonly meetingsRepository: MeetingsRepository;
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
};

const THREE_HOURS_MS = 3 * 60 * 60_000;

const until = () => {
  let happen = () => {};
  const happened = new Promise<void>((resolve) => {
    happen = resolve;
  });
  return { happen, happened };
};

const heldBackDeletes = () => {
  const deleting = until();
  const landing = until();
  const late = (land: AudioStore["deleteKept"]): AudioStore["deleteKept"] => async (audio, version) => {
    deleting.happen();
    await landing.happened;
    await land(audio, version);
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
      const upload = async (meetingId: MeetingId) => {
        clock.set(new Date(clock.now().getTime() + 60_000));
        const slot = await meetings.requestUploadSlotFor(alex, meetingId);
        if (!slot.ok) throw new Error(slot.error);
        expect(audioStore.receive(slot.value, recording)).toBe("stored");
        return slot.value;
      };
      const uploaded = async () => {
        const started = await meetings.startUnscheduledMeetingFor(alex);
        if (!started.ok) throw new Error(started.error);
        const { id } = started.value.meeting;
        await meetings.recordConsentFor(alex, id);
        await upload(id);
        clock.set(new Date(clock.now().getTime() + THREE_HOURS_MS));
        return id;
      };
      const mine = await uploaded();
      const free = await uploaded();

      return {
        meetings,
        meetingsRepository,
        audioStore,
        entitlementProvider,
        meetingsWith,
        clock,
        upload,
        mine,
        takeTheFreePlace: async () => expect((await meetings.confirmUploadFor(alex, free)).ok).toBe(true),
        openTheFreePlace: async () => {
          const lease = processingLease(clock.now());
          await meetingsRepository.startProcessing(alexAndSam.id, free, lease);
          await meetingsRepository.endProcessing(alexAndSam.id, free, lease, { status: "failed", reason: "analysis-failed" });
        },
        storedAudio: async () => {
          const stored = await meetingsRepository.find(alexAndSam.id, mine);
          const audio = { householdId: alexAndSam.id, meetingId: mine };
          return { status: stored?.status, audio: stored?.audioVersion && (await audioStore.get(audio, stored.audioVersion)) };
        },
      };
    };
    const uploadedWithItsAudio = { status: "uploaded", audio: recording };

    it("keeps a recording accepted after a refused confirm, whose deletes land late", async () => {
      const test = await setUp();
      const { meetings, meetingsRepository, audioStore, mine } = test;
      const { deleting, landing, late } = heldBackDeletes();
      const refusing = test.meetingsWith({
        audioStore: { ...audioStore, deleteKept: late(audioStore.deleteKept), deleteUpload: late(audioStore.deleteUpload) },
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
      const clearing = test.meetingsWith({ audioStore: { ...audioStore, deleteKept: late(audioStore.deleteKept) } });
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

    it("keeps a recording accepted just before a new slot would clear it", async () => {
      const test = await setUp();
      const { meetings, audioStore, mine } = test;
      const overtaken = test.meetingsWith({
        audioStore: {
          ...audioStore,
          inspectKept: async (audio) => {
            await meetings.confirmUploadFor(alex, mine);
            return audioStore.inspectKept(audio);
          },
        },
      });

      expect(await overtaken.requestUploadSlotFor(alex, mine)).toEqual({ ok: false, error: "meeting-not-in-progress" });
      expect(await test.storedAudio()).toEqual(uploadedWithItsAudio);
    });
  });
};
