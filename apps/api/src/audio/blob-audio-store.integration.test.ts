import { AzuriteContainer, type StartedAzuriteContainer } from "@testcontainers/azurite";
import { HouseholdId, MeetingId } from "@kin/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { systemClock } from "../clock/system-clock";
import { describeAudioStore } from "./audio-store.shared-suite";
import { makeBlobAudioStore } from "./blob-audio-store";
import type { UploadSlot } from "./ports";

let azurite: StartedAzuriteContainer;
let containersMade = 0;

beforeAll(async () => {
  azurite = await new AzuriteContainer("mcr.microsoft.com/azure-storage/azurite:3.35.0")
    .withInMemoryPersistence()
    .withSkipApiVersionCheck()
    .start();
});

afterAll(async () => {
  await azurite?.stop();
});

const nextPrefix = () => {
  containersMade += 1;
  return `audio${containersMade}`;
};

const upload = async (slot: UploadSlot, audio: Uint8Array) => {
  const response = await fetch(slot.url, { method: slot.method, headers: slot.headers, body: audio });
  return response.ok ? "stored" : "refused";
};

describeAudioStore("Azure Blob Storage on Azurite", async () => ({
  store: makeBlobAudioStore(
    { connectionString: azurite.getConnectionString(), containerPrefix: nextPrefix(), emulator: true },
    systemClock,
  ),
  now: systemClock.now,
  upload,
}));

describe("an upload slot from the Blob audio store", () => {
  const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
  const firstMeeting = { householdId: alexAndSamsId, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d") };
  const secondMeeting = { householdId: alexAndSamsId, meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f") };
  const audio = new Uint8Array([1, 2, 3]);

  it("can only create and write its own blob: it can't read or delete it, or reach another Meeting's", async () => {
    const store = makeBlobAudioStore(
      { connectionString: azurite.getConnectionString(), containerPrefix: nextPrefix(), emulator: true },
      systemClock,
    );
    const slot = await store.uploadSlotFor(firstMeeting, new Date(Date.now() + 15 * 60_000));
    const signed = new URL(slot.url);
    const otherMeetingsUrl = new URL(signed);
    otherMeetingsUrl.pathname = signed.pathname.replace(firstMeeting.meetingId, secondMeeting.meetingId);

    expect(signed.searchParams.get("sr")).toBe("b");
    expect(signed.searchParams.get("sp")).toBe("cw");
    expect(await upload(slot, audio)).toBe("stored");
    expect((await fetch(slot.url)).status).toBe(403);
    expect((await fetch(slot.url, { method: "DELETE" })).status).toBe(403);
    expect(await upload({ ...slot, url: otherMeetingsUrl.toString() }, audio)).toBe("refused");
    expect(await store.get(firstMeeting)).toEqual(audio);
    expect(await store.inspect(secondMeeting)).toBeUndefined();
  });
});

describe("Blob audio store not told it's talking to the emulator", () => {
  it("signs slots for https only, so Azurite's http endpoint refuses the upload", async () => {
    const store = makeBlobAudioStore(
      { connectionString: azurite.getConnectionString(), containerPrefix: nextPrefix() },
      systemClock,
    );
    const audio = {
      householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
    };

    const slot = await store.uploadSlotFor(audio, new Date(Date.now() + 15 * 60_000));

    expect(new URL(slot.url).searchParams.get("spr")).toBe("https");
    expect(await upload(slot, new Uint8Array([1, 2, 3]))).toBe("refused");
    expect(await store.inspect(audio)).toBeUndefined();
  });
});
