import { MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { audioNamed } from "./audio-names";

const id = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const meetingId = MeetingId.parse(id);

describe("the Meeting's audio a stored name means", () => {
  it.each([
    [`${id}/9`, { meetingId, slotNumber: 9, isKept: true }],
    [`uploads/${id}/10`, { meetingId, slotNumber: 10, isKept: false }],
    [id, { meetingId, slotNumber: 0, isKept: true }],
    [`uploads/${id}`, { meetingId, slotNumber: 0, isKept: false }],
  ])("reads %s", (name, audio) => {
    expect(audioNamed(name)).toEqual(audio);
  });

  it.each([`${id}-old`, `${id}/abc`, `${id}/`, `${id}/09`, `${id}/-1`, `${id}/1/2`, `uploads/${id}/1.5`, `uploads/uploads/${id}/1`, "uploads/", "household"])(
    "reads no audio from %s, which isn't exactly a name Lovekeep gives",
    (name) => {
      expect(audioNamed(name)).toBeUndefined();
    },
  );
});
