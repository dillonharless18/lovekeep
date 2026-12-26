import { BlobServiceClient } from "@azure/storage-blob";
import { MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { systemClock } from "../clock/system-clock";
import { useAzurite } from "../testing/azurite";
import { readThroughBlobStorage } from "../testing/read-through-blob-storage";
import { alexAndSam } from "../testing/households";
import { describeAudioStore, fifteenMinutesFrom, kept, readSlotOrThrow } from "./audio-store.shared-suite";
import { makeBlobAudioStore } from "./blob-audio-store";
import type { UploadSlot } from "./ports";

const azuriteConnectionString = useAzurite();
let containersMade = 0;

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
    { connectionString: azuriteConnectionString(), containerPrefix: nextPrefix(), emulator: true },
    systemClock,
  ),
  now: systemClock.now,
  upload,
  download: readThroughBlobStorage,
  waitUntil: (time) => new Promise((resolve) => setTimeout(resolve, Math.max(0, time.getTime() - Date.now()))),
}));

describe("an upload slot from the Blob audio store", () => {
  const alexAndSamsId = alexAndSam.id;
  const firstMeeting = { householdId: alexAndSamsId, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };
  const secondMeeting = { householdId: alexAndSamsId, meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"), slotNumber: 1 };
  const audio = new Uint8Array([1, 2, 3]);

  it("can only create and write its own upload: it can't read or delete it, or reach kept audio or another Meeting's", async () => {
    const store = makeBlobAudioStore(
      { connectionString: azuriteConnectionString(), containerPrefix: nextPrefix(), emulator: true },
      systemClock,
    );
    const slot = await store.uploadSlotFor(firstMeeting, fifteenMinutesFrom(systemClock));
    const signed = new URL(slot.url);
    const otherMeetingsUrl = new URL(signed);
    otherMeetingsUrl.pathname = signed.pathname.replace(firstMeeting.meetingId, secondMeeting.meetingId);
    const keptAudioUrl = new URL(signed);
    keptAudioUrl.pathname = signed.pathname.replace(`/uploads/${firstMeeting.meetingId}`, `/${firstMeeting.meetingId}`);

    expect(signed.searchParams.get("sr")).toBe("b");
    expect(signed.searchParams.get("sp")).toBe("cw");
    expect(await upload(slot, audio)).toBe("stored");
    expect((await fetch(slot.url)).status).toBe(403);
    expect((await fetch(slot.url, { method: "DELETE" })).status).toBe(403);
    expect(await upload({ ...slot, url: otherMeetingsUrl.toString() }, audio)).toBe("refused");
    expect(await upload({ ...slot, url: keptAudioUrl.toString() }, audio)).toBe("refused");
    expect(keptAudioUrl.pathname).not.toBe(signed.pathname);
    const uploaded = await store.inspect(firstMeeting);
    expect(uploaded?.sizeBytes).toBe(audio.byteLength);
    expect(uploaded && (await store.get(firstMeeting, uploaded.version))).toBeUndefined();
    expect(await store.inspect(secondMeeting)).toBeUndefined();
  });
});

describe("a read slot from the Blob audio store", () => {
  it("can only read the Meeting's kept audio: it can't write or delete it", async () => {
    const store = makeBlobAudioStore(
      { connectionString: azuriteConnectionString(), containerPrefix: nextPrefix(), emulator: true },
      systemClock,
    );
    const meeting = { householdId: alexAndSam.id, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };
    const audio = new Uint8Array([1, 2, 3]);
    const confirmed = await kept({ store, now: systemClock.now, upload }, meeting, audio);

    const slot = await readSlotOrThrow(store, meeting, confirmed.version, fifteenMinutesFrom(systemClock));

    expect(new URL(slot.url).searchParams.get("sp")).toBe("r");
    expect(await upload({ url: slot.url, method: "PUT", headers: { "x-ms-blob-type": "BlockBlob" }, expiresAt: slot.expiresAt }, new Uint8Array([9]))).toBe("refused");
    expect((await fetch(slot.url, { method: "DELETE" })).status).toBe(403);
    expect(await store.get(meeting, confirmed.version)).toEqual(audio);
  });
});

describe("clearing a Household's uploads from the Blob audio store", () => {
  it("also clears blocks a slot staged without committing them", async () => {
    const prefix = nextPrefix();
    const store = makeBlobAudioStore({ connectionString: azuriteConnectionString(), containerPrefix: prefix, emulator: true }, systemClock);
    const meeting = { householdId: alexAndSam.id, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };
    const slot = await store.uploadSlotFor(meeting, new Date(Date.now() + 15 * 60_000));
    const blockId = Buffer.from("block-1").toString("base64");
    await fetch(`${slot.url}&comp=block&blockid=${encodeURIComponent(blockId)}`, { method: "PUT", body: new Uint8Array([1, 2, 3]) });
    const container = BlobServiceClient.fromConnectionString(azuriteConnectionString()).getContainerClient(`${prefix}-${meeting.householdId}`);
    const listed = async () => {
      const names: string[] = [];
      for await (const blob of container.listBlobsFlat({ includeUncommitedBlobs: true })) names.push(blob.name);
      return names;
    };
    expect(await listed()).toEqual([`uploads/${meeting.meetingId}/1`]);

    await store.clearUploads(meeting.householdId, [meeting]);

    expect(await listed()).toEqual([]);
  });
});

describe("audio the Blob audio store holds from before slots had numbers", () => {
  const meeting = { householdId: alexAndSam.id, meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d") };
  const audio = new Uint8Array([1, 2, 3]);

  it("is slot 0's: an upload under way is still confirmed, and a later slot deletes it", async () => {
    const containerPrefix = nextPrefix();
    const store = makeBlobAudioStore({ connectionString: azuriteConnectionString(), containerPrefix, emulator: true }, systemClock);
    const beforeNumbers = { ...meeting, slotNumber: 0 };
    const container = BlobServiceClient.fromConnectionString(azuriteConnectionString()).getContainerClient(`${containerPrefix}-${meeting.householdId}`);
    await container.create();
    await container.getBlockBlobClient(`uploads/${meeting.meetingId}`).upload(audio, audio.byteLength);

    const upload = await store.inspect(beforeNumbers);
    const confirmed = upload && (await store.keep(beforeNumbers, upload.version));

    expect(confirmed && (await store.get(beforeNumbers, confirmed.version))).toEqual(audio);
    expect(await container.getBlockBlobClient(meeting.meetingId).exists()).toBe(true);
    await store.deleteEarlier({ ...meeting, slotNumber: 1 });
    expect(confirmed && (await store.get(beforeNumbers, confirmed.version))).toBeUndefined();
  });
});

describe("Blob audio store not told it's talking to the emulator", () => {
  it("refuses Azurite's http endpoint before handing out any slot", () => {
    expect(() =>
      makeBlobAudioStore({ connectionString: azuriteConnectionString(), containerPrefix: nextPrefix() }, systemClock),
    ).toThrow(/https/);
  });
});
