import { MeetingId } from "@lovekeep/shared";
import type { RecordingNotesStore } from "./ports";

const first = { meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), slotNumber: 1 };
const second = { meetingId: MeetingId.parse("8b2c3d4e-5f60-4b7c-9d8e-0f1a2b3c4d5e"), slotNumber: 3 };

export const describeRecordingNotesStore = (name: string, makeStore: () => RecordingNotesStore) => {
  describe(`RecordingNotesStore: ${name}`, () => {
    it("holds none before any is saved", async () => {
      expect(await makeStore().load()).toEqual([]);
    });

    it("hands back the notes saved last, and none once they're all gone", async () => {
      const store = makeStore();
      await store.save([first]);
      await store.save([first, second]);
      expect(await store.load()).toEqual([first, second]);

      await store.save([]);

      expect(await store.load()).toEqual([]);
    });
  });
};
