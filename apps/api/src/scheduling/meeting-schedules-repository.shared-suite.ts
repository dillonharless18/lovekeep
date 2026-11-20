import { HouseholdId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const everyOtherTuesday = (householdId: HouseholdId): MeetingSchedule => ({
  householdId,
  recurrence: {
    rule: {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
      timeZone: "America/New_York",
      firstOn: "2026-11-24",
    },
    changes: [
      { occurrence: "2026-12-08", kind: "skipped" },
      { occurrence: "2026-12-22", kind: "moved", date: "2026-12-23", time: "18:30" },
    ],
  },
  invite: {
    sequence: 2,
    holders: [
      { address: "alex@example.com", name: "Alex" },
      { address: "sam@example.com", name: "Sam" },
    ],
  },
});

// The single description of how any MeetingSchedulesRepository behaves. Runs
// against the in-memory fake (fast suite) and Postgres (integration suite).
export const describeMeetingSchedulesRepository = (
  name: string,
  makeRepository: () => Promise<MeetingSchedulesRepository>,
) => {
  describe(`MeetingSchedulesRepository: ${name}`, () => {
    it("has no schedule for a Household that hasn't set one", async () => {
      const repository = await makeRepository();

      expect(await repository.find(alexAndSamsId)).toBeUndefined();
    });

    it("keeps a schedule with its changes and invite, exactly as saved", async () => {
      const repository = await makeRepository();
      const schedule = everyOtherTuesday(alexAndSamsId);

      await repository.save(schedule);

      expect(await repository.find(alexAndSamsId)).toEqual(schedule);
    });

    it("replaces the Household's schedule, leaving other Households' alone", async () => {
      const repository = await makeRepository();
      await repository.save(everyOtherTuesday(alexAndSamsId));
      await repository.save(everyOtherTuesday(jordanAndRileysId));
      const monthly: MeetingSchedule = {
        householdId: alexAndSamsId,
        recurrence: {
          rule: {
            cadence: { kind: "monthly", week: "last", weekday: "friday" },
            time: "08:15",
            timeZone: "Europe/London",
            firstOn: "2026-11-27",
          },
          changes: [],
        },
        invite: { sequence: 3, holders: [] },
      };

      await repository.save(monthly);

      expect(await repository.find(alexAndSamsId)).toEqual(monthly);
      expect(await repository.find(jordanAndRileysId)).toEqual(everyOtherTuesday(jordanAndRileysId));
    });

    it("deletes the Household's schedule, again without complaint, and no other", async () => {
      const repository = await makeRepository();
      await repository.save(everyOtherTuesday(alexAndSamsId));
      await repository.save(everyOtherTuesday(jordanAndRileysId));

      await repository.deleteFor(alexAndSamsId);
      await repository.deleteFor(alexAndSamsId);

      expect(await repository.find(alexAndSamsId)).toBeUndefined();
      expect(await repository.find(jordanAndRileysId)).toBeDefined();
    });
  });
};
