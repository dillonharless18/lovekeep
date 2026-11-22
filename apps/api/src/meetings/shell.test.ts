import { HouseholdId, MeetingId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Identity } from "../sessions/core";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { makeMeetings, type Meetings } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");
const alex: Identity = { provider: "apple", subject: "apple-alex" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
};

const setUp = (households: readonly Household[] = [alexAndSam]) => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const clock = makeFakeClock(now);
  const meetings = makeMeetings({
    householdsRepository: makeFakeHouseholdsRepository(households),
    meetingsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  return { meetings, meetingsRepository, clock };
};

describe("startUnscheduledMeetingFor", () => {
  it("starts a Meeting now, with no schedule needed", async () => {
    const { meetings } = setUp();

    const started = await meetings.startUnscheduledMeetingFor(alex);

    expect(started).toEqual({
      ok: true,
      value: {
        meeting: {
          id: expect.any(String),
          status: "in-progress",
          startedAt: "2026-11-20T17:00:00.000Z",
          consent: null,
        },
        joined: false,
      },
    });
  });

  it("joins the Meeting already in progress rather than starting another", async () => {
    const { meetings, meetingsRepository } = setUp();
    const first = await meetings.startUnscheduledMeetingFor(alex);

    const second = await meetings.startUnscheduledMeetingFor(alex);

    expect(second.ok && second.value.joined).toBe(true);
    expect(second.ok && second.value.meeting).toEqual(first.ok && first.value.meeting);
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("lands two phones starting at once in the same Meeting", async () => {
    const { meetings, meetingsRepository } = setUp();

    const [one, other] = await Promise.all([
      meetings.startUnscheduledMeetingFor(alex),
      meetings.startUnscheduledMeetingFor(alex),
    ]);

    expect(one.ok && one.value.meeting.id).toBe(other.ok && other.value.meeting.id);
    expect(await meetingsRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.startUnscheduledMeetingFor(alex)).toEqual({ ok: false, error: "household-not-set-up" });
  });
});

const jordan: Identity = { provider: "apple", subject: "apple-jordan" };

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"), name: "Jordan", identity: jordan },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const [alexMember, samMember] = alexAndSam.members;
const consentTime = new Date("2026-11-20T17:02:00Z");

const startedMeetingId = async (meetings: Meetings, identity: Identity) => {
  const started = await meetings.startUnscheduledMeetingFor(identity);
  if (!started.ok) throw new Error(started.error);
  return started.value.meeting.id;
};

describe("recordConsentFor", () => {
  it("stores Consent on the Meeting, naming every Member, with the caller as Recording Member", async () => {
    const { meetings, meetingsRepository, clock } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    clock.set(consentTime);

    const recorded = await meetings.recordConsentFor(alex, meetingId);

    const members = [
      { id: alexMember.id, name: "Alex" },
      { id: samMember.id, name: "Sam" },
    ];
    expect(recorded).toEqual({
      ok: true,
      value: expect.objectContaining({
        id: meetingId,
        consent: { givenAt: "2026-11-20T17:02:00.000Z", recordingMemberId: alexMember.id, members },
      }),
    });
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.consent).toEqual({
      givenAt: consentTime,
      recordingMemberId: alexMember.id,
      members,
    });
  });

  it("keeps the first Consent when it's given again", async () => {
    const { meetings, meetingsRepository, clock } = setUp();
    const meetingId = await startedMeetingId(meetings, alex);
    clock.set(consentTime);
    const first = await meetings.recordConsentFor(alex, meetingId);
    clock.set(new Date("2026-11-20T17:04:00Z"));

    const again = await meetings.recordConsentFor(alex, meetingId);

    expect(again).toEqual(first);
    expect((await meetingsRepository.find(alexAndSam.id, meetingId))?.consent?.givenAt).toEqual(consentTime);
  });

  it("gives both API instances the first Consent stored when they confirm at once", async () => {
    const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
    const meetingsRepository = makeFakeMeetingsRepository();
    const instanceAt = (time: Date) =>
      makeMeetings({ householdsRepository, meetingsRepository, idGenerator: makeFakeIdGenerator(), clock: makeFakeClock(time) });
    const first = instanceAt(consentTime);
    const second = instanceAt(new Date("2026-11-20T17:03:00Z"));
    const meetingId = await startedMeetingId(first, alex);

    const [one, other] = await Promise.all([
      first.recordConsentFor(alex, meetingId),
      second.recordConsentFor(alex, meetingId),
    ]);

    expect(other).toEqual(one);
    expect(one.ok && one.value.consent?.givenAt).toBe("2026-11-20T17:02:00.000Z");
  });

  it("refuses another Household's Meeting as not found, and leaves it without Consent", async () => {
    const { meetings, meetingsRepository } = setUp([alexAndSam, jordanAndRiley]);
    const jordansMeetingId = await startedMeetingId(meetings, jordan);

    expect(await meetings.recordConsentFor(alex, jordansMeetingId)).toEqual({ ok: false, error: "meeting-not-found" });
    expect((await meetingsRepository.find(jordanAndRiley.id, jordansMeetingId))?.consent).toBeUndefined();
  });

  it("refuses before the Household is set up", async () => {
    const { meetings } = setUp([]);

    expect(await meetings.recordConsentFor(alex, MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"))).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});
