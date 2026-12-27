import { err, MeetingId, MemberId, ok, type MeetingView } from "@lovekeep/shared";
import { afterConsent, confirmationToggled, consentStage, everyoneConfirmed } from "./core";

const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" };

describe("everyoneConfirmed", () => {
  it("waits for every Member to confirm", () => {
    expect(everyoneConfirmed([alex, sam], new Set())).toBe(false);
    expect(everyoneConfirmed([alex, sam], new Set([alex.id]))).toBe(false);
    expect(everyoneConfirmed([alex, sam], new Set([alex.id, sam.id]))).toBe(true);
  });
});

describe("confirmationToggled", () => {
  it("confirms a Member, then takes it back", () => {
    const confirmed = confirmationToggled(new Set(), sam.id);

    expect(confirmed).toEqual(new Set([sam.id]));
    expect(confirmationToggled(confirmed, sam.id)).toEqual(new Set());
  });
});

describe("afterConsent", () => {
  const consented: MeetingView = {
    id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
    status: "in-progress",
    startedAt: "2026-11-01T09:30:00.000Z",
    consent: { givenAt: "2026-11-01T09:31:00.000Z", recordingMemberId: alex.id, members: [alex, sam] },
    failureReason: null,
  };

  it("names the Recording Member once Consent is recorded", () => {
    expect(afterConsent(ok(consented))).toEqual({ kind: "recorded", recordingMember: "Alex" });
  });

  it("says Lovekeep couldn't be reached", () => {
    expect(afterConsent(err("unreachable"))).toEqual({ kind: "unreachable" });
  });

  it("says the Meeting can't be found", () => {
    expect(afterConsent(err("meeting-not-found"))).toEqual({ kind: "meeting-not-found" });
  });

  it("says the Meeting is already over", () => {
    expect(afterConsent(err("meeting-not-in-progress"))).toEqual({ kind: "meeting-not-in-progress" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterConsent(err(error))).toBeUndefined();
  });
});

describe("consentStage", () => {
  const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

  it("asks for Consent before there's an outcome, and again after Lovekeep couldn't be reached", () => {
    expect(consentStage(meetingId, undefined)).toEqual({ kind: "asking", meetingId, unreachable: false });
    expect(consentStage(meetingId, { kind: "unreachable" })).toEqual({ kind: "asking", meetingId, unreachable: true });
  });

  it("goes on to the recorder once Consent is recorded", () => {
    expect(consentStage(meetingId, { kind: "recorded", recordingMember: "Alex" })).toEqual({ kind: "recorded", meetingId });
  });

  it("ends when the link names no Meeting, or the Meeting can't be found", () => {
    expect(consentStage(undefined, undefined)).toEqual({ kind: "ended", message: "consent.meetingNotFound" });
    expect(consentStage(meetingId, { kind: "meeting-not-found" })).toEqual({ kind: "ended", message: "consent.meetingNotFound" });
  });

  it.each(["on-partners-phone", "on-your-other-phone"] as const)("stops asking when the Meeting is %s", (kind) => {
    expect(consentStage(meetingId, { kind })).toEqual({ kind: "held-elsewhere", error: kind });
  });

  it("ends when the Meeting is no longer in progress", () => {
    expect(consentStage(meetingId, { kind: "meeting-not-in-progress" })).toEqual({
      kind: "ended",
      message: "consent.meetingNotInProgress",
    });
  });
});
