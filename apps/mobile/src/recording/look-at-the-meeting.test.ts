import { err, PhoneId, type Result } from "@lovekeep/shared";
import { makeFakeLovekeepApi } from "../api/fake-lovekeep-api";
import type { LovekeepApi } from "../api/ports";
import { endMeeting } from "../home/end-meeting";
import { signedIn } from "../test-support/couple";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { askForTheAgenda, lookAtTheMeeting } from "./look-at-the-meeting";
import { openUploadSlot } from "./open-upload-slot";
import { makeRecordingNotes } from "./recording-notes";

const alexsMeeting = async ({ consented = true } = {}) => {
  const api = makeFakeLovekeepApi();
  const alex = await signedIn(api, "Alex");
  await api.setUpHousehold(alex, { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "UTC" });
  const started = await api.startMeeting(alex);
  if (!started.ok) throw new Error(started.error);
  const { id } = started.value;
  if (consented) await api.recordConsent(alex, id);
  const callOn =
    (lovekeepApi: LovekeepApi) =>
    <T, E extends string>(request: (api: LovekeepApi, token: string) => Promise<Result<T, E>>) =>
      request(lovekeepApi, alex);
  const notes = makeRecordingNotes(makeFakeRecordingNotesStore());
  const tablet = api.onPhone(PhoneId.parse("11111111-2222-4333-8444-555555555555"));
  return { api, alex, id, callOn, notes, tablet };
};

describe("who a Meeting is for this phone to end", () => {
  it("is learnt from the look before ending a Meeting", async () => {
    const { api, alex, id, callOn, notes, tablet } = await alexsMeeting();
    await api.requestUploadSlot(alex, id);
    const call = callOn(tablet);

    await endMeeting({ call, look: () => lookAtTheMeeting(call, notes, id) }, id, () => ({ unsettledRecording: true, leftBehind: undefined }));

    expect(notes.isNotToEnd(id)).toBe(true);
  });

  it("is learnt from the look between two slot requests", async () => {
    const { id, callOn, notes, tablet } = await alexsMeeting();
    const call = callOn({ ...tablet, requestUploadSlot: async () => err("upload-slot-changed") });

    await openUploadSlot({ call, look: () => lookAtTheMeeting(call, notes, id) }, id, { after: 0 }, () => true);

    expect(notes.isNotToEnd(id)).toBe(true);
  });

  it("isn't learnt from an answer that names this phone", async () => {
    const { api, id, callOn, notes } = await alexsMeeting();
    notes.attempt(id, 1);

    await lookAtTheMeeting(callOn(api), notes, id);
    await askForTheAgenda(callOn(api), notes);

    expect(notes.isNotToEnd(id)).toBe(false);
  });

  it.each([
    ["counts when this phone had a recording as it asked", true],
    ["is ignored when the recording began only while it waited", false],
  ])("a missing Consent %s", async (_, recordingFirst) => {
    const { api, id, callOn, notes } = await alexsMeeting({ consented: false });
    if (recordingFirst) notes.attempt(id, 1);
    const looking = lookAtTheMeeting(callOn(api), notes, id);
    if (!recordingFirst) notes.attempt(id, 1);
    await Promise.all([looking, askForTheAgenda(callOn(api), notes)]);

    expect(notes.isNotToEnd(id)).toBe(recordingFirst);
  });

  it("isn't learnt from an answer asked for in a session that ended meanwhile", async () => {
    const { id, callOn, notes, tablet } = await alexsMeeting();
    const asking = [lookAtTheMeeting(callOn(tablet), notes, id), askForTheAgenda(callOn(tablet), notes)];

    notes.sessionEnded();
    await Promise.all(asking);

    expect(notes.isNotToEnd(id)).toBe(false);
  });
});
