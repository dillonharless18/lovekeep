import { MeetingId, type Result } from "@kin/shared";
import { makeFakeKinApi } from "../api/fake-kin-api";
import type { KinApi } from "../api/ports";
import { signedIn } from "../test-support/couple";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import type { DiscardRecordingError } from "./core";
import { meetingsThrownAwayAfter, notesStoredAs } from "./notes";
import { makeRecordingNotes } from "./recording-notes";

const noteOnAMeeting = { meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };

const setUp = async () => {
  const api = makeFakeKinApi();
  const alex = await signedIn(api, "Alex");
  await api.setUpHousehold(alex, { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "UTC" });
  const started = await api.startMeeting(alex);
  if (!started.ok) throw new Error(started.error);
  const meetingId = started.value.id;
  await api.recordConsent(alex, meetingId);
  const slot = await api.requestUploadSlot(alex, meetingId);
  if (!slot.ok) throw new Error(slot.error);
  const store = makeFakeRecordingNotesStore();
  const call = <T, E extends string>(request: (kinApi: KinApi, token: string) => Promise<Result<T, E>>) => request(api, alex);
  const status = async () => {
    const meeting = await api.getMeeting(alex, meetingId);
    return meeting.ok && meeting.value.status;
  };
  return { api, store, call, status, note: { meetingId, slotNumber: slot.value.slotNumber } };
};

describe("the phone's recording notes", () => {
  it("tell Kin nothing about a recording this phone still holds", async () => {
    const { store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    await notes.holding(note);

    await notes.tellKin(call);

    expect(await status()).toBe("in-progress");
    expect(store.stored()).toEqual([note]);
  });

  it("tell Kin after a restart about the recording the phone held when Kin was closed, once", async () => {
    const { store, call, status, note } = await setUp();
    await makeRecordingNotes(store).holding(note);

    await makeRecordingNotes(store).tellKin(call);

    expect(await status()).toBe("ended");
    expect(store.stored()).toEqual([]);
  });

  it("keep a discard Kin couldn't be told of, over a restart, until it can be", async () => {
    const { api, store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    await notes.holding(note);
    api.setUnreachable(true);
    await notes.thrownAway(call, note.meetingId);
    expect(store.stored()).toEqual([note]);

    api.setUnreachable(false);
    await makeRecordingNotes(store).tellKin(call);

    expect(await status()).toBe("ended");
    expect(store.stored()).toEqual([]);
  });

  it("drop a discard Kin refuses because the slot is now another recording's", async () => {
    const { api, store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    await notes.holding(note);
    await call((kinApi, token) => kinApi.requestUploadSlot(token, note.meetingId));

    await notes.thrownAway(call, note.meetingId);

    expect(await status()).toBe("in-progress");
    expect(api.meetingInProgress("Alex")).toBeDefined();
    expect(store.stored()).toEqual([]);
  });

  const slowToHear = (call: Awaited<ReturnType<typeof setUp>>["call"]) => {
    let hear = () => {};
    const heard = new Promise<void>((resolve) => (hear = resolve));
    let reach = () => {};
    const reached = new Promise<void>((resolve) => (reach = resolve));
    let asked = 0;
    const slowCall: typeof call = async (request) => {
      asked += 1;
      reach();
      await heard;
      return call(request);
    };
    return { slowCall, hear, reached, asked: () => asked };
  };

  // Counts calls: Kin answers a repeated discard alike, so no state shows it was told twice.
  it("tell Kin once, however many ask while it's hearing", async () => {
    const { store, call, note } = await setUp();
    await makeRecordingNotes(store).holding(note);
    const notes = makeRecordingNotes(store);
    const { slowCall, hear, asked } = slowToHear(call);

    const telling = [notes.tellKin(slowCall), notes.tellKin(slowCall), notes.thrownAway(slowCall, note.meetingId)] as const;
    hear();

    expect((await Promise.all(telling))[2]).toMatchObject({ ok: true });
    expect(asked()).toBe(1);
  });

  it("keep the note of a newer recording made while Kin hears about an older one of the same Meeting", async () => {
    const { store, call, note } = await setUp();
    await makeRecordingNotes(store).holding(note);
    const notes = makeRecordingNotes(store);
    const { slowCall, hear, reached } = slowToHear(call);
    const telling = notes.tellKin(slowCall);
    await reached;
    const newer = { ...note, slotNumber: note.slotNumber + 1 };

    await notes.holding(newer);
    hear();
    await telling;

    expect(store.stored()).toEqual([newer]);
  });

  it("follow a recording to its newer slot, and go once Kin has it", async () => {
    const { store, note } = await setUp();
    const notes = makeRecordingNotes(store);
    await notes.holding(note);
    await notes.holding({ ...note, slotNumber: 2 });
    expect(store.stored()).toEqual([{ ...note, slotNumber: 2 }]);

    await notes.nothingToTell(note.meetingId);

    expect(store.stored()).toEqual([]);
  });
});

describe("meetingsThrownAwayAfter", () => {
  const { meetingId } = noteOnAMeeting;
  const refused = (error: DiscardRecordingError) => ({ meetingId, answer: { ok: false, error } as const });

  it("holds a Meeting once from the moment its recording is thrown away, whatever Kin answers but that it's still open", () => {
    const waiting = meetingsThrownAwayAfter([], { meetingId });

    expect(waiting).toEqual([meetingId]);
    expect(meetingsThrownAwayAfter(waiting, refused("unreachable"))).toEqual([meetingId]);
    expect(meetingsThrownAwayAfter(waiting, refused("meeting-not-in-progress"))).toEqual([meetingId]);
    expect(meetingsThrownAwayAfter(waiting, refused("upload-slot-changed"))).toEqual([]);
  });
});

describe("notesStoredAs", () => {
  const note = noteOnAMeeting;

  it("reads back the notes stored, and none from nothing or from what it can't read", () => {
    expect(notesStoredAs(JSON.stringify([note]))).toEqual([note]);
    for (const stored of [null, "not json", JSON.stringify([{ slotNumber: 1 }])]) expect(notesStoredAs(stored)).toEqual([]);
  });
});
