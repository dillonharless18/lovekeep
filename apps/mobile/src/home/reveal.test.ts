import { err, MeetingId, ok } from "@lovekeep/shared";
import { afterReveal, offersReveal } from "./reveal";

const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

describe("offersReveal", () => {
  it("offers it only on the partner's phone while the Meeting is held on the other", () => {
    expect(offersReveal({ kind: "held-elsewhere", meetingId, held: { kind: "partners-phone", name: "Alex" } })).toBe(true);
    expect(offersReveal({ kind: "held-elsewhere", meetingId, held: { kind: "your-other-phone" } })).toBe(false);
    expect(offersReveal({ kind: "record", meetingId })).toBe(false);
  });
});

describe("afterReveal", () => {
  it("says the topics now show, that the Meeting is over, or that Lovekeep couldn't be reached", () => {
    const tooLate = { kind: "not-revealed", problem: "home.revealTooLate" };
    expect(afterReveal(ok(undefined))).toEqual({ kind: "revealed" });
    expect(afterReveal(err("meeting-not-in-progress"))).toEqual(tooLate);
    expect(afterReveal(err("meeting-not-found"))).toEqual(tooLate);
    expect(afterReveal(err("unreachable"))).toEqual({ kind: "not-revealed", problem: "common.unreachable" });
    expect(afterReveal(err("signed-out"))).toBeUndefined();
    expect(afterReveal(err("household-not-set-up"))).toBeUndefined();
  });
});
