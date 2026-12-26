import { MeetingId, type Result } from "@kin/shared";
import { makeFakeKinApi } from "../api/fake-kin-api";
import type { KinApi } from "../api/ports";
import { signedIn } from "../test-support/couple";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { notesStoredAs } from "./notes";
import { makeRecordingNotes } from "./recording-notes";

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

describe("notesStoredAs", () => {
  const note = { meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };

  it("reads back the notes stored, and none from nothing or from what it can't read", () => {
    expect(notesStoredAs(JSON.stringify([note]))).toEqual([note]);
    for (const stored of [null, "not json", JSON.stringify([{ slotNumber: 1 }])]) expect(notesStoredAs(stored)).toEqual([]);
  });
});
