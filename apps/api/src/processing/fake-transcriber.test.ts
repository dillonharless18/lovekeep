import { describe, expect, it } from "vitest";
import { makeFakeTranscriber } from "./fake-transcriber";
import type { ReadSlot } from "../audio/ports";
import { alexAndSam } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recording } from "../testing/recording";
import type { TranscriptionRequest } from "./ports";

const expiresAt = new Date("2026-11-20T18:00:00Z");
const readableSlot: ReadSlot = { url: "https://audio.fake.invalid/readable", sizeBytes: recording.byteLength, expiresAt };
const unreadableSlot: ReadSlot = { ...readableSlot, url: "https://audio.fake.invalid/gone" };
const readsOnlyTheReadableSlot = (slot: ReadSlot) => (slot.url === readableSlot.url ? recording : undefined);

const readableRequest: TranscriptionRequest = {
  recording: { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 1 },
  audio: readableSlot,
  language: "en",
};
const unreadableRequest: TranscriptionRequest = { ...readableRequest, audio: unreadableSlot };

const transcript = { segments: [{ speaker: "Speaker 1", text: "Should we go to Asheville?" }] };

describe("the fake Transcriber", () => {
  it("returns the Transcript the test supplies for audio it can read, in the language asked for", async () => {
    const transcriber = makeFakeTranscriber(readsOnlyTheReadableSlot);
    transcriber.answers("en", transcript);

    expect(await transcriber.transcribe(readableRequest)).toEqual({ ok: true, value: transcript });
  });

  it("fails when no Transcript was supplied for the language", async () => {
    const transcriber = makeFakeTranscriber(readsOnlyTheReadableSlot);

    expect(await transcriber.transcribe(readableRequest)).toEqual({
      ok: false,
      error: "transcription-failed",
    });
  });

  it("fails for audio it can't read", async () => {
    const transcriber = makeFakeTranscriber(readsOnlyTheReadableSlot);
    transcriber.answers("en", transcript);

    expect((await transcriber.transcribe(unreadableRequest)).ok).toBe(false);
  });

  it("fails on request, even with a Transcript supplied", async () => {
    const transcriber = makeFakeTranscriber(readsOnlyTheReadableSlot);
    transcriber.answers("en", transcript);
    transcriber.fails();

    expect((await transcriber.transcribe(readableRequest)).ok).toBe(false);
  });

  it("transcribes again once it recovers from failing", async () => {
    const transcriber = makeFakeTranscriber(readsOnlyTheReadableSlot);
    transcriber.answers("en", transcript);
    transcriber.fails();

    transcriber.recovers();

    expect(await transcriber.transcribe(readableRequest)).toEqual({ ok: true, value: transcript });
  });

  it("can't make out audio it was told it can't, while transcribing any other", async () => {
    const otherSlot: ReadSlot = { ...readableSlot, url: "https://audio.fake.invalid/other" };
    const transcriber = makeFakeTranscriber((slot) =>
      slot.url === otherSlot.url ? new Uint8Array([...recording, 0x01]) : recording,
    );
    transcriber.answers("en", transcript);

    transcriber.cantMakeOut(new Uint8Array(recording));

    expect(await transcriber.transcribe(readableRequest)).toEqual({
      ok: false,
      error: "transcription-failed",
    });
    expect(await transcriber.transcribe({ ...readableRequest, audio: otherSlot })).toEqual({ ok: true, value: transcript });
  });

  it("reads the audio through a reader that answers later, as a service reading a URL does", async () => {
    const transcriber = makeFakeTranscriber(async (slot) => readsOnlyTheReadableSlot(slot));
    transcriber.answers("en", transcript);

    expect(await transcriber.transcribe(readableRequest)).toEqual({ ok: true, value: transcript });
    expect((await transcriber.transcribe(unreadableRequest)).ok).toBe(false);
  });
});
