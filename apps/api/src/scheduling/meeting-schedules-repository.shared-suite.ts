import { HouseholdId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

// Postgres needs both Households to exist before their schedules.
export const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
export const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const everyOtherTuesday = (householdId: HouseholdId): MeetingSchedule => ({
  householdId,
  recurrence: {
    rule: {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
      firstOn: "2026-11-24",
      lastStartedOn: "2026-11-10",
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
    upToDate: true,
    timeZone: "America/New_York",
  },
});

export type MeetingSchedulesRepositorySubject = {
  readonly repository: MeetingSchedulesRepository;
  readonly deleteHousehold: (householdId: HouseholdId) => Promise<void>;
};

export const describeMeetingSchedulesRepository = (
  name: string,
  makeSubject: () => Promise<MeetingSchedulesRepositorySubject>,
) => {
  const makeRepository = async () => (await makeSubject()).repository;

  describe(`MeetingSchedulesRepository: ${name}`, () => {
    it("refuses to keep a schedule for a Household that's gone, and keeps none of its", async () => {
      const { repository, deleteHousehold } = await makeSubject();
      await repository.save(everyOtherTuesday(alexAndSamsId));

      await deleteHousehold(alexAndSamsId);

      expect(await repository.find(alexAndSamsId)).toBeUndefined();
      expect(await repository.save(everyOtherTuesday(alexAndSamsId))).toEqual({ ok: false, error: "household-gone" });
      expect(await repository.save(everyOtherTuesday(jordanAndRileysId))).toEqual({ ok: true, value: undefined });
    });

    it("has no schedule for a Household that hasn't set one", async () => {
      const repository = await makeRepository();

      expect(await repository.find(alexAndSamsId)).toBeUndefined();
      expect(await repository.recurrences()).toEqual([]);
    });

    it("lists every Household's recurrence, and not a deleted one's", async () => {
      const repository = await makeRepository();
      await repository.save(everyOtherTuesday(alexAndSamsId));
      await repository.save(everyOtherTuesday(jordanAndRileysId));

      await repository.deleteFor(alexAndSamsId);

      expect(await repository.recurrences()).toEqual([
        { householdId: jordanAndRileysId, recurrence: everyOtherTuesday(jordanAndRileysId).recurrence },
      ]);
    });

    it("keeps a schedule with its changes and invite, exactly as saved", async () => {
      const repository = await makeRepository();
      const schedule = everyOtherTuesday(alexAndSamsId);

      await repository.save(schedule);

      expect(await repository.find(alexAndSamsId)).toStrictEqual(schedule);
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
            firstOn: "2026-11-27",
          },
          changes: [],
        },
        invite: { sequence: 3, holders: [], upToDate: false, timeZone: "Europe/London" },
      };

      await repository.save(monthly);

      expect(await repository.find(alexAndSamsId)).toStrictEqual(monthly);
      expect(await repository.find(jordanAndRileysId)).toEqual(everyOtherTuesday(jordanAndRileysId));
    });

    it("deletes the Household's schedule, handing it back once, and no other", async () => {
      const repository = await makeRepository();
      await repository.save(everyOtherTuesday(alexAndSamsId));
      await repository.save(everyOtherTuesday(jordanAndRileysId));

      const deleted = await repository.deleteFor(alexAndSamsId);
      const again = await repository.deleteFor(alexAndSamsId);

      expect(deleted).toEqual(everyOtherTuesday(alexAndSamsId));
      expect(again).toBeUndefined();
      expect(await repository.find(alexAndSamsId)).toBeUndefined();
      expect(await repository.find(jordanAndRileysId)).toBeDefined();
    });
  });
};
