import { HouseholdId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Identity } from "../sessions/core";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { makeMeetings } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");
const alex: Identity = { provider: "apple", subject: "apple-alex" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
};

const setUp = (households: readonly Household[] = [alexAndSam]) => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const meetings = makeMeetings({
    householdsRepository: makeFakeHouseholdsRepository(households),
    meetingsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
  });
  return { meetings, meetingsRepository };
};

describe("startUnscheduledMeetingFor", () => {
  it("starts a Meeting now, with no schedule needed", async () => {
    const { meetings } = setUp();

    const started = await meetings.startUnscheduledMeetingFor(alex);

    expect(started).toEqual({
      ok: true,
      value: {
        meeting: { id: expect.any(String), status: "in-progress", startedAt: "2026-11-20T17:00:00.000Z" },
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
