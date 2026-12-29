import { MeetingId, ok, PhoneId, type MeetingView, type Result } from "@lovekeep/shared";
import { makeFakeLovekeepApi } from "../api/fake-lovekeep-api";
import type { LovekeepApi } from "../api/ports";
import { signedIn } from "../test-support/couple";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import type { DiscardRecordingError, GetMeetingError } from "./core";
import { meetingsThrownAwayAfter, notesStoredAs, startAfterTelling, type RecordingNote } from "./notes";
import { makeRecordingNotes, type RecordingNotes } from "./recording-notes";

const noteOnAMeeting = { meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };

const setUp = async () => {
  const api = makeFakeLovekeepApi();
  const alex = await signedIn(api, "Alex");
  await api.setUpHousehold(alex, { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "UTC" });
  const started = await api.startMeeting(alex);
  if (!started.ok) throw new Error(started.error);
  const meetingId = started.value.id;
  await api.recordConsent(alex, meetingId);
  const slot = await api.requestUploadSlot(alex, meetingId);
  if (!slot.ok) throw new Error(slot.error);
  const store = makeFakeRecordingNotesStore();
  const call = <T, E extends string>(request: (lovekeepApi: LovekeepApi, token: string) => Promise<Result<T, E>>) => request(api, alex);
  const status = async () => {
    const meeting = await api.getMeeting(alex, meetingId);
    return meeting.ok && meeting.value.status;
  };
  return { api, store, call, status, note: { meetingId, slotNumber: slot.value.slotNumber } };
};

const holding = async (notes: RecordingNotes, { meetingId, slotNumber }: RecordingNote) => {
  const attempt = notes.attempt(meetingId, slotNumber);
  await notes.holding(attempt);
  return attempt;
};

describe("the phone's recording notes", () => {
  it("tell Lovekeep nothing about a recording this phone still holds", async () => {
    const { store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    await holding(notes, note);

    await notes.tellLovekeep(call);

    expect(await status()).toBe("in-progress");
    expect(store.stored()).toEqual([note]);
  });

  it("count a recording as unsettled from before its recorder starts until Lovekeep has it, it's thrown away or there turns out to be none", async () => {
    const { store, call, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const unsettledNow = () => notes.hasUnsettledRecordingOf(note.meetingId);
    expect(unsettledNow()).toBe(false);

    const sent = notes.attempt(note.meetingId, note.slotNumber);
    expect(unsettledNow()).toBe(true);
    await notes.nothingToTell(sent);
    expect(unsettledNow()).toBe(false);

    const thrownAway = await holding(notes, note);
    expect(unsettledNow()).toBe(true);
    await notes.thrownAway(call, thrownAway);
    expect(unsettledNow()).toBe(false);
  });

  it("tell Lovekeep after a restart about the recording the phone held when Lovekeep was closed, once", async () => {
    const { store, call, status, note } = await setUp();
    await holding(makeRecordingNotes(store), note);

    await makeRecordingNotes(store).tellLovekeep(call);

    expect(await status()).toBe("ended");
    expect(store.stored()).toEqual([]);
  });

  it("tell Lovekeep after a restart about a recording that has had a newer slot since, whose answer never came", async () => {
    const { api, store, call, status, note } = await setUp();
    await holding(makeRecordingNotes(store), note);
    await call((lovekeepApi, token) => lovekeepApi.requestUploadSlot(token, note.meetingId, { recording: note.slotNumber }));

    await makeRecordingNotes(store).tellLovekeep(call);

    expect(await status()).toBe("ended");
    expect(api.meetingInProgress("Alex")).toBeUndefined();
  });

  it("keep a discard Lovekeep couldn't be told of, over a restart, until it can be", async () => {
    const { api, store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    api.setUnreachable(true);
    await notes.thrownAway(call, attempt);
    expect(store.stored()).toEqual([note]);

    api.setUnreachable(false);
    await makeRecordingNotes(store).tellLovekeep(call);

    expect(await status()).toBe("ended");
    expect(store.stored()).toEqual([]);
  });

  it("drop a discard Lovekeep refuses because the Meeting has a newer recording", async () => {
    const { api, store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    await call((lovekeepApi, token) => lovekeepApi.requestUploadSlot(token, note.meetingId));

    await notes.thrownAway(call, attempt);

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

  // Counts calls: Lovekeep answers a repeated discard alike, so no state shows it was told twice.
  it("tell Lovekeep once, however many ask while it's hearing", async () => {
    const { store, call, note } = await setUp();
    await holding(makeRecordingNotes(store), note);
    const notes = makeRecordingNotes(store);
    const { slowCall, hear, asked } = slowToHear(call);

    const telling = [notes.tellLovekeep(slowCall), notes.tellLovekeep(slowCall), notes.tellLovekeep(slowCall)] as const;
    hear();

    for (const told of await Promise.all(telling)) expect(told).toMatchObject([{ answer: { ok: true } }]);
    expect(asked()).toBe(1);
  });

  it("keep the note of a newer recording made while Lovekeep hears about an older one of the same Meeting", async () => {
    const { store, call, note } = await setUp();
    await holding(makeRecordingNotes(store), note);
    const notes = makeRecordingNotes(store);
    const { slowCall, hear, reached } = slowToHear(call);
    const telling = notes.tellLovekeep(slowCall);
    await reached;
    const newer = { ...note, slotNumber: note.slotNumber + 1 };

    await holding(notes, newer);
    hear();
    await telling;

    expect(store.stored()).toEqual([newer]);
  });

  it("stay a newer recording's, whatever an older one of the same Meeting comes to", async () => {
    const { store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const older = await holding(notes, note);
    const newer = { ...note, slotNumber: note.slotNumber + 1 };
    const latest = await holding(notes, newer);

    await notes.holding(older);
    await notes.nothingToTell(older);
    expect(await notes.thrownAway(call, older)).toBeUndefined();

    expect(store.stored()).toEqual([newer]);
    expect(await status()).toBe("in-progress");
    await notes.thrownAway(call, latest);
    expect(store.stored()).toEqual([]);
  });

  it("stop waiting for Lovekeep after 10 seconds, and tell it again the next time", async () => {
    const { store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    jest.useFakeTimers();
    const telling = notes.thrownAway(() => new Promise(() => {}), attempt);
    await jest.advanceTimersByTimeAsync(10_000);
    jest.useRealTimers();
    expect(await telling).toEqual({ ok: false, error: "unreachable" });
    expect(store.stored()).toEqual([note]);

    await notes.tellLovekeep(call);

    expect(await status()).toBe("ended");
  });

  it("stop waiting after 10 seconds more for Lovekeep to say whether that Meeting is over, before a start", async () => {
    const { store, call, note } = await setUp();
    await holding(makeRecordingNotes(store), note);
    jest.useFakeTimers();
    const asking = makeRecordingNotes(store).tellLovekeepBeforeStart(() => new Promise(() => {}));
    await jest.advanceTimersByTimeAsync(20_000);
    jest.useRealTimers();

    expect(await asking).toBe("lovekeep-unreachable");
    expect(await makeRecordingNotes(store).tellLovekeepBeforeStart(call)).toBe("may-start");
  });

  it("keep a recording only until the session ends, then tell Lovekeep it's gone", async () => {
    const { store, call, status, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    const recording = { uri: "file:///recording.m4a", sizeBytes: 48_000 };
    notes.keep({ attempt, recording, slotToFollow: note.slotNumber, end: { kind: "unreachable" } });
    expect(notes.kept()?.recording).toEqual(recording);

    notes.sessionEnded();
    await notes.tellLovekeep(call);

    expect(notes.kept()).toBeUndefined();
    expect(await status()).toBe("ended");
  });

  it.each(["discarded or sent", "the session ended"])("never bring back a kept recording by a look answered after it went: %s", async (how) => {
    const { api, call, store, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    const recording = { uri: "file:///recording.m4a", sizeBytes: 48_000 };
    const onTablet = api.onPhone(PhoneId.parse("11111111-2222-4333-8444-555555555555"));
    const looked = await call((_, token) => onTablet.getMeeting(token, note.meetingId));
    notes.keep({ attempt, recording, slotToFollow: note.slotNumber, end: { kind: "too-large" } });

    if (how === "the session ended") notes.sessionEnded();
    else await notes.nothingToTell(attempt);
    notes.meetingLookedAt(attempt, looked);

    expect(looked).toMatchObject({ value: { heldOn: { kind: "your-other-phone" } } });
    expect(notes.kept()).toBeUndefined();
  });

  it("learn nothing about a kept recording from a look at another Meeting", async () => {
    const { api, call, store, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);
    notes.keep({ attempt, recording: { uri: "file:///recording.m4a", sizeBytes: 48_000 }, slotToFollow: note.slotNumber, end: { kind: "too-large" } });
    const looked = await call((_, token) => api.getMeeting(token, note.meetingId));
    if (!looked.ok) throw new Error(looked.error);
    const other = MeetingId.parse("8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    const heldOn = { kind: "your-other-phone" } as const;

    notes.meetingLookedAt(attempt, ok({ ...looked.value, id: other, heldOn }));
    expect(notes.kept()?.end).toEqual({ kind: "too-large" });

    notes.meetingLookedAt(attempt, ok({ ...looked.value, heldOn }));
    expect(notes.kept()?.end).toEqual({ kind: "too-large", refusedBefore: true });
  });

  it("go once Lovekeep has the recording", async () => {
    const { store, note } = await setUp();
    const notes = makeRecordingNotes(store);
    const attempt = await holding(notes, note);

    await notes.nothingToTell(attempt);

    expect(store.stored()).toEqual([]);
  });
});

describe("startAfterTelling", () => {
  const loadedAs = (status: MeetingView["status"]) =>
    ({
      ok: true,
      value: {
        id: noteOnAMeeting.meetingId,
        status,
        startedAt: "2026-11-21T15:00:00.000Z",
        consent: null,
        failureReason: null,
      },
    }) as const;
  const failedWith = (error: GetMeetingError) => ({ ok: false, error }) as const;

  it("lets a new recording start with nothing left to tell, or only discards of Meetings that aren't open", () => {
    expect(startAfterTelling([])).toBe("may-start");
    expect(startAfterTelling([loadedAs("ended"), loadedAs("uploaded"), failedWith("meeting-not-found")])).toBe("may-start");
  });

  it.each([loadedAs("in-progress"), failedWith("unreachable"), failedWith("signed-out")])(
    "holds it back while one of those Meetings may still be open: %j",
    (loaded) => {
      expect(startAfterTelling([loadedAs("ended"), loaded])).toBe("lovekeep-unreachable");
    },
  );
});

describe("meetingsThrownAwayAfter", () => {
  const { meetingId } = noteOnAMeeting;
  const refused = (error: DiscardRecordingError) => ({ meetingId, answer: { ok: false, error } as const });
  const discarded = {
    meetingId,
    answer: {
      ok: true,
      value: { id: meetingId, status: "ended", startedAt: "2026-11-21T15:00:00.000Z", consent: null, failureReason: null },
    },
  } as const;

  it("holds a Meeting once from the moment its recording is thrown away, before Lovekeep answers", () => {
    const waiting = meetingsThrownAwayAfter([], { meetingId });

    expect(waiting).toEqual([meetingId]);
    expect(meetingsThrownAwayAfter(waiting, { meetingId })).toEqual([meetingId]);
  });

  it.each<DiscardRecordingError>(["upload-slot-changed", "consent-missing", "not-recording-member", "not-recording-phone"])(
    "lets the Meeting go when Lovekeep refuses the discard because the Meeting may still be open: %s",
    (error) => {
      expect(meetingsThrownAwayAfter([meetingId], refused(error))).toEqual([]);
    },
  );

  it.each<DiscardRecordingError>(["unreachable", "signed-out", "meeting-not-in-progress", "meeting-not-found", "household-not-set-up"])(
    "keeps holding the Meeting after any other refusal: %s",
    (error) => {
      expect(meetingsThrownAwayAfter([meetingId], refused(error))).toEqual([meetingId]);
    },
  );

  it("keeps holding the Meeting once Lovekeep has discarded it", () => {
    expect(meetingsThrownAwayAfter([meetingId], discarded)).toEqual([meetingId]);
  });
});

describe("notesStoredAs", () => {
  const note = noteOnAMeeting;

  it("reads back the notes stored, and none from nothing or from what it can't read", () => {
    expect(notesStoredAs(JSON.stringify([note]))).toEqual([note]);
    for (const stored of [null, "not json", JSON.stringify([{ slotNumber: 1 }])]) expect(notesStoredAs(stored)).toEqual([]);
  });
});
