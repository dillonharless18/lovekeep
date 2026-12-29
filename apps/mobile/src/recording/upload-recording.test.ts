import { err, MAX_AUDIO_BYTES, type MeetingErrors, type MeetingId, type ProcessingFailureReason, type Result } from "@lovekeep/shared";
import { makeFakeLovekeepApi } from "../api/fake-lovekeep-api";
import type { LovekeepApi } from "../api/ports";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";
import { makeRecordingNotes, type RecordingAttempt } from "./recording-notes";
import { uploadRecording } from "./upload-recording";

const identityToken = "alex-apple-token";
const startedAt = new Date("2026-11-21T15:00:00.000Z");

type Storage = Parameters<typeof makeFakeRecordingUploader>[0];

const setUp = async (
  options: {
    readonly sizeBytes?: number;
    readonly consent?: boolean;
    readonly storage?: (receive: Storage, passTime: (ms: number) => void, endSession: () => void) => Storage;
    readonly slotRefusedWith?: MeetingErrors["requestUploadSlot"];
    readonly firstSlotRequestIsLate?: boolean;
    readonly secondSlotRefusedWith?: MeetingErrors["requestUploadSlot"];
    readonly lookRefusedWith?: MeetingErrors["get"];
  } = {},
) => {
  let now = startedAt;
  const passTime = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const api = makeFakeLovekeepApi({ now: () => now });
  api.registerIdentityToken(identityToken, "apple");
  const signedIn = await api.signIn({ provider: "apple", identityToken });
  if (!signedIn.ok) throw new Error(signedIn.error);
  const { sessionToken } = signedIn.value;
  await api.setUpHousehold(sessionToken, {
    yourName: "Alex",
    otherMembers: [{ name: "Sam" }],
    language: "en",
    timeZone: "America/New_York",
  });
  const started = await api.startMeeting(sessionToken);
  if (!started.ok) throw new Error(started.error);
  if (options.consent ?? true) await api.recordConsent(sessionToken, started.value.id);
  const startSlot = await api.requestUploadSlot(sessionToken, started.value.id);
  const slotNumber = startSlot.ok ? startSlot.value.slotNumber : 0;

  const recorder = makeFakeAudioRecorder(options.sizeBytes === undefined ? {} : { sizeBytes: options.sizeBytes });
  await recorder.start();
  const recording = await recorder.stop();
  if (!recording.ok) throw new Error(recording.error);

  const storage = options.storage ? options.storage(api.receiveUpload, passTime, () => api.endSession(sessionToken)) : api.receiveUpload;
  let stored = () => {};
  const firstPut = new Promise<void>((resolve) => (stored = resolve));
  const uploader = makeFakeRecordingUploader((slot, sizeBytes) => {
    stored();
    return storage(slot, sizeBytes);
  });
  const { slotRefusedWith, secondSlotRefusedWith, lookRefusedWith } = options;
  let slotsAskedFor = 0;
  let lateRequest: (() => ReturnType<LovekeepApi["requestUploadSlot"]>) | undefined;
  const requestUploadSlot: LovekeepApi["requestUploadSlot"] = async (...request) => {
    slotsAskedFor += 1;
    if (slotRefusedWith) return err(slotRefusedWith);
    if (secondSlotRefusedWith && slotsAskedFor === 2) return err(secondSlotRefusedWith);
    if (!options.firstSlotRequestIsLate || lateRequest) return api.requestUploadSlot(...request);
    lateRequest = () => api.requestUploadSlot(...request);
    return err("unreachable");
  };
  const getMeeting: LovekeepApi["getMeeting"] = async (...request) => (lookRefusedWith ? err(lookRefusedWith) : api.getMeeting(...request));
  const lovekeepApi: LovekeepApi = { ...api, requestUploadSlot, getMeeting };
  const call = <T, E extends string>(request: (lovekeepApi: LovekeepApi, token: string) => Promise<Result<T, E>>) =>
    request(lovekeepApi, sessionToken);
  const notesStore = makeFakeRecordingNotesStore();
  const recordingNotes = makeRecordingNotes(notesStore);
  const notes = { ...recordingNotes, thrownAway: (attempt: RecordingAttempt) => recordingNotes.thrownAway(call, attempt) };
  let slotToFollow = slotNumber;
  const upload = async (meetingId: MeetingId = started.value.id, householdHeld = () => true) => {
    const attempt = recordingNotes.attempt(meetingId, slotNumber);
    await recordingNotes.holding(attempt);
    const outcome = await uploadRecording({ call, householdHeld, uploader, recorder, notes }, { attempt, recording: recording.value, slotToFollow });
    slotToFollow = recordingNotes.kept()?.slotToFollow ?? slotToFollow;
    return outcome;
  };
  const status = async (token = sessionToken) => {
    const meeting = await api.getMeeting(token, started.value.id);
    return meeting.ok && meeting.value.status;
  };
  const statusAfterSigningInAgain = async () => {
    const again = await api.signIn({ provider: "apple", identityToken });
    if (!again.ok) throw new Error(again.error);
    await makeRecordingNotes(notesStore).tellLovekeep((request) => request(api, again.value.sessionToken));
    return status(again.value.sessionToken);
  };
  return {
    api,
    sessionToken,
    meetingId: started.value.id,
    slotNumber,
    lateRequestLands: async () => lateRequest?.(),
    storageHasIt: () => firstPut,
    recorder,
    uploader,
    upload,
    kept: recordingNotes.kept,
    foundNotToEnd: () => recordingNotes.foundNotToEnd(started.value.id),
    status,
    notesStored: notesStore.stored,
    statusAfterSigningInAgain,
    endSession: () => api.endSession(sessionToken),
    failMeetingFor: (reason: ProcessingFailureReason) => api.failMeeting(identityToken, started.value.id, reason),
    markUploaded: () => api.uploadMeeting(identityToken, started.value.id),
    setConfirmReachable: (reachable: boolean) => api.setUnreachable(new Set(reachable ? [] : ["confirmUpload"])),
  };
};

describe("uploadRecording", () => {
  it("puts the recording through a slot, confirms it, and removes it from the phone", async () => {
    const { upload, status, recorder, notesStored } = await setUp();

    const end = await upload();

    expect(end).toEqual({ kind: "uploaded", meeting: expect.objectContaining({ status: "uploaded" }) });
    expect(await status()).toBe("uploaded");
    expect(recorder.recordingsOnDevice()).toEqual([]);
    expect(notesStored()).toEqual([]);
  });

  it("asks for a fresh slot when the first one has expired by the time the audio arrives", async () => {
    let puts = 0;
    const { upload, status } = await setUp({
      storage: (receive, passTime) => (slot, sizeBytes) => {
        puts += 1;
        if (puts === 1) passTime(16 * 60_000);
        return receive(slot, sizeBytes);
      },
    });

    expect((await upload())?.kind).toBe("uploaded");
    expect(await status()).toBe("uploaded");
  });

  it("sends the recording again when a slot opened by an older app's late request took its audio's place", async () => {
    const test = await setUp();
    const confirmArrives = test.api.holdNextRequest("confirmUpload");
    const uploading = test.upload();
    await test.storageHasIt();
    await test.api.requestUploadSlot(test.sessionToken, test.meetingId);
    confirmArrives();

    expect((await uploading).kind).toBe("uploaded");
    expect(await test.status()).toBe("uploaded");
  });

  it("uploads on a second try, though Lovekeep handles the first try's slot request once the audio has arrived", async () => {
    const test = await setUp({ firstSlotRequestIsLate: true });
    expect(await test.upload()).toEqual({ kind: "unreachable" });
    const confirmArrives = test.api.holdNextRequest("confirmUpload");
    const uploading = test.upload();
    await test.storageHasIt();

    expect(await test.lateRequestLands()).toEqual(err("upload-slot-changed"));
    confirmArrives();

    expect((await uploading).kind).toBe("uploaded");
  });

  it("tries again through the slot after the one its last try was given, without looking at the Meeting", async () => {
    const { upload, api, uploader } = await setUp();
    uploader.setReachable(false);
    expect(await upload()).toEqual({ kind: "unreachable" });
    uploader.setReachable(true);
    api.setUnreachable(new Set(["getMeeting"]));

    expect((await upload()).kind).toBe("uploaded");
  });

  it("keeps the recording when a Meeting whose audio had gone can't take another upload", async () => {
    const test = await setUp({ secondSlotRefusedWith: "too-many-meetings-today" });
    const confirmArrives = test.api.holdNextRequest("confirmUpload");
    const uploading = test.upload();
    await test.storageHasIt();
    await test.api.requestUploadSlot(test.sessionToken, test.meetingId);
    confirmArrives();

    expect(await uploading).toEqual({ kind: "too-many-meetings-today" });
    expect(test.recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("keeps the recording when the look at the Meeting after a refused slot doesn't find it", async () => {
    const { upload, api, sessionToken, meetingId, recorder } = await setUp({ lookRefusedWith: "meeting-not-found" });
    await api.requestUploadSlot(sessionToken, meetingId);

    expect(await upload()).toEqual({ kind: "meeting-not-found" });
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("uploads through the next slot when Lovekeep opened one whose answer never came", async () => {
    const { upload, api, sessionToken, meetingId, slotNumber } = await setUp();
    await api.requestUploadSlot(sessionToken, meetingId, { recording: slotNumber, after: slotNumber });

    expect((await upload()).kind).toBe("uploaded");
  });

  it("keeps the recording on the phone when storage can't be reached, leaving the Meeting in progress", async () => {
    const { upload, status, recorder, uploader } = await setUp();
    uploader.setReachable(false);

    expect(await upload()).toEqual({ kind: "unreachable" });
    expect(await status()).toBe("in-progress");
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("keeps no recording whose upload fails once its Household isn't held", async () => {
    const { upload, meetingId, kept, recorder, uploader } = await setUp();
    uploader.setReachable(false);

    await upload(meetingId, () => false);

    expect(kept()).toBeUndefined();
    expect(recorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps the recording on the phone when the slot is refused for want of an Entitlement", async () => {
    const { upload, status, recorder } = await setUp({ slotRefusedWith: "no-entitlement" });

    expect(await upload()).toEqual({ kind: "no-entitlement" });
    expect(await status()).toBe("in-progress");
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("confirms a Meeting that is already uploaded, says Lovekeep had its recording, and removes this one", async () => {
    const { upload, recorder, markUploaded } = await setUp();
    markUploaded();

    const end = await upload();

    expect(end).toEqual({ kind: "had-already" });
    expect(recorder.recordingsOnDevice()).toEqual([]);
  });

  it.each([
    ["unreachable", { firstSlotRequestIsLate: true }],
    ["too-large", { sizeBytes: MAX_AUDIO_BYTES + 1 }],
    ["not-taken", { slotRefusedWith: "upload-slot-changed" }],
    ["no-entitlement", { slotRefusedWith: "no-entitlement" }],
    ["too-many-meetings-today", { slotRefusedWith: "too-many-meetings-today" }],
  ] as const)("ends as %s without forgetting that the Meeting isn't this phone's to end", async (kind, options) => {
    const { upload, kept, foundNotToEnd } = await setUp(options);
    foundNotToEnd();

    expect(await upload()).toEqual({ kind, refusedBefore: true });
    expect(kept()?.end).toEqual({ kind, refusedBefore: true });
  });

  it("keeps the recording when Lovekeep's own copy turned out unusable", async () => {
    const { upload, kept, recorder, failMeetingFor } = await setUp();
    failMeetingFor("audio-empty");

    expect(await upload()).toEqual({ kind: "recording-unusable" });
    expect(kept()?.end).toEqual({ kind: "recording-unusable" });
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("keeps the recording for another try when the confirm of an already uploaded Meeting can't be reached", async () => {
    const { upload, recorder, markUploaded, setConfirmReachable } = await setUp();
    markUploaded();
    setConfirmReachable(false);
    const firstTry = await upload();
    setConfirmReachable(true);

    expect(firstTry).toEqual({ kind: "unreachable" });
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
    expect((await upload()).kind).toBe("had-already");
    expect(recorder.recordingsOnDevice()).toEqual([]);
  });

  it("removes the recording when the session has ended", async () => {
    const { upload, recorder, endSession } = await setUp();
    endSession();

    expect(await upload()).toEqual({ kind: "session-ended" });
    expect(recorder.recordingsOnDevice()).toEqual([]);
  });

  it("ends the Meeting once the same person signs in again, when the session ended during the upload", async () => {
    const { upload, recorder, statusAfterSigningInAgain } = await setUp({
      storage: (receive, _passTime, endSession) => (slot, sizeBytes) => {
        endSession();
        return receive(slot, sizeBytes);
      },
    });

    expect(await upload()).toEqual({ kind: "session-ended" });

    expect(recorder.recordingsOnDevice()).toEqual([]);
    expect(await statusAfterSigningInAgain()).toBe("ended");
  });

  it("neither uploads nor confirms an empty recording", async () => {
    const { upload, status, recorder } = await setUp({ sizeBytes: 0 });

    expect(await upload()).toEqual({ kind: "nothing-recorded" });
    expect(await status()).toBe("in-progress");
    expect(recorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps a recording Lovekeep refuses as too large, leaving its Meeting to the person", async () => {
    const { upload, status, recorder } = await setUp({ storage: (receive) => (slot) => receive(slot, MAX_AUDIO_BYTES + 1) });

    expect(await upload()).toEqual({ kind: "too-large" });
    expect(await status()).toBe("in-progress");
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });

  it("asks for Consent again when the Meeting has none, and keeps the recording", async () => {
    const { upload, status, recorder } = await setUp({ consent: false });

    expect(await upload()).toEqual({ kind: "consent-needed" });
    expect(await status()).toBe("in-progress");
    expect(recorder.recordingsOnDevice()).toHaveLength(1);
  });
});
