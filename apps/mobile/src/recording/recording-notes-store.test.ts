import { MeetingId } from "@lovekeep/shared";
import type * as InMemorySecureStore from "../test-support/in-memory-secure-store";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { describeRecordingNotesStore } from "./recording-notes-store.shared-suite";
import { secureRecordingNotesStore } from "./secure-recording-notes-store";

// Module mock: expo-secure-store is native and can't run under Jest. The
// stand-in keeps state, and the tests assert on that state.
jest.mock("expo-secure-store", () => jest.requireActual("../test-support/in-memory-secure-store").secureStore);

const { standIn } = jest.requireActual<typeof InMemorySecureStore>("../test-support/in-memory-secure-store");

const note = { meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };

beforeEach(() => {
  standIn.reset();
});

describeRecordingNotesStore("fake", makeFakeRecordingNotesStore);
describeRecordingNotesStore("expo-secure-store over an in-memory stand-in", () => secureRecordingNotesStore);

describe("secureRecordingNotesStore", () => {
  it("holds none when what's stored can't be read back", async () => {
    await secureRecordingNotesStore.save([note]);
    standIn.corrupt();

    expect(await secureRecordingNotesStore.load()).toEqual([]);
  });

  it("neither fails a load nor a save while the Keychain can't be used", async () => {
    standIn.lock();

    await secureRecordingNotesStore.save([note]);

    expect(await secureRecordingNotesStore.load()).toEqual([]);
  });
});
