import { err, MeetingId, ok } from "@lovekeep/shared";
import { afterReveal, offersReveal } from "./reveal";

const meetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

describe("offersReveal", () => {
  const onPartnersPhone = { kind: "held-elsewhere", meetingId, held: { kind: "partners-phone", name: "Alex" } } as const;

  it("offers it only on the partner's phone while the Meeting is held on the other", () => {
    expect(offersReveal({ action: onPartnersPhone, partnerLinked: true })).toBe(true);
    expect(offersReveal({ action: { kind: "held-elsewhere", meetingId, held: { kind: "your-other-phone" } }, partnerLinked: true })).toBe(false);
    expect(offersReveal({ action: { kind: "record", meetingId }, partnerLinked: true })).toBe(false);
  });

  it("doesn't offer it once the partner who started the Meeting has left", () => {
    expect(offersReveal({ action: onPartnersPhone, partnerLinked: false })).toBe(false);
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
