import { UPLOAD_SLOT_LIFETIME_MS, type MeetingId, type UploadSlotView } from "@kin/shared";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import type { Household } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { recording } from "../testing/recording";
import { signedInMemberOf } from "../testing/signed-in-member";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import type { MeetingsRepository } from "./ports";
import { makeMeetings } from "./shell";

export const meetingsExportSection: ExportSectionContract = { empty: [] };

export const meetingsOwnerSubject = (repositories: {
  readonly meetingsRepository: MeetingsRepository;
  readonly householdsRepository: HouseholdsRepository;
}): HouseholdDataOwnerSubject => {
  const { meetingsRepository, householdsRepository } = repositories;
  const keptAt = new Date("2026-11-20T17:00:00Z");
  const clock = makeFakeClock(keptAt);
  const audioStore = makeFakeAudioStore(clock);
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore,
    workQueue: makeIdleWorkQueue(),
    entitlementProvider: makeFakeEntitlementProvider(),
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  let recorded: ReadonlyMap<Household["id"], { readonly meetingId: MeetingId; readonly slot: UploadSlotView }> =
    new Map();

  return {
    owner: meetings.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      await householdsRepository.create(household);
      const signedIn = signedInMemberOf(household);
      const started = await meetings.startUnscheduledMeetingFor(signedIn);
      if (!started.ok) throw new Error(started.error);
      const meetingId = started.value.meeting.id;
      const consented = await meetings.recordConsentFor(signedIn, meetingId);
      if (!consented.ok) throw new Error(consented.error);
      const slot = await meetings.requestUploadSlotFor(signedIn, meetingId);
      if (!slot.ok) throw new Error(slot.error);
      audioStore.receive(slot.value, recording);
      recorded = new Map([...recorded, [household.id, { meetingId, slot: slot.value }]]);
    },
    holdsDataFor: async (household) => {
      const kept = recorded.get(household.id);
      if (kept) {
        clock.set(new Date(keptAt.getTime() + UPLOAD_SLOT_LIFETIME_MS - 60_000));
        audioStore.receive(kept.slot, recording);
      }
      const holdsAudio =
        kept !== undefined && (await audioStore.inspect({ householdId: household.id, meetingId: kept.meetingId }));
      return Boolean(holdsAudio) || (await meetingsRepository.allFor(household.id)).length > 0;
    },
  };
};
