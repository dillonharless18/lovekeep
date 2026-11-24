import { HouseholdId, MeetingId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { recordConsent, toMeetingView, type Consent, type Meeting } from "./core";

const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" };
const now = new Date("2026-11-20T17:05:00Z");

const meeting: Meeting = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  status: "in-progress",
  startedAt: new Date("2026-11-20T17:00:00Z"),
};

describe("recordConsent", () => {
  it("records every Member's names, the Recording Member and the time", () => {
    expect(recordConsent({ meeting, members: [alex, sam], recordingMemberId: sam.id, now })).toEqual({
      kind: "record",
      consent: { givenAt: now, recordingMemberId: sam.id, members: [alex, sam] },
    });
  });

  it("keeps the Consent already given rather than giving it again", () => {
    const given: Consent = { givenAt: new Date("2026-11-20T17:01:00Z"), recordingMemberId: alex.id, members: [alex, sam] };

    expect(
      recordConsent({ meeting: { ...meeting, consent: given }, members: [alex, sam], recordingMemberId: sam.id, now }),
    ).toEqual({ kind: "already-recorded", consent: given });
  });

  it("gives no Consent for a Meeting that's no longer in progress", () => {
    expect(
      recordConsent({ meeting: { ...meeting, status: "uploaded" }, members: [alex, sam], recordingMemberId: sam.id, now }),
    ).toEqual({ kind: "not-in-progress" });
  });

  it("keeps the Consent of a Meeting that's no longer in progress", () => {
    const given: Consent = { givenAt: new Date("2026-11-20T17:01:00Z"), recordingMemberId: alex.id, members: [alex, sam] };

    expect(
      recordConsent({
        meeting: { ...meeting, status: "uploaded", consent: given },
        members: [alex, sam],
        recordingMemberId: sam.id,
        now,
      }),
    ).toEqual({ kind: "already-recorded", consent: given });
  });
});

describe("toMeetingView", () => {
  it("shows a Meeting without Consent as having none", () => {
    expect(toMeetingView(meeting).consent).toBeNull();
  });

  it("shows the Consent given, with its time", () => {
    const consent: Consent = { givenAt: now, recordingMemberId: alex.id, members: [alex, sam] };

    expect(toMeetingView({ ...meeting, consent }).consent).toEqual({
      givenAt: "2026-11-20T17:05:00.000Z",
      recordingMemberId: alex.id,
      members: [alex, sam],
    });
  });
});
