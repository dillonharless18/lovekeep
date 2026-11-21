import { HouseholdId, ImportantDateId, MAX_IMPORTANT_DATES, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import type { ImportantDate } from "./core";
import type { ImportantDatesRepository } from "./ports";

export const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    {
      id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
      name: "Alex",
      identity: { provider: "apple", subject: "apple-alex" },
    },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
};

export const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    {
      id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
      name: "Jordan",
      identity: { provider: "apple", subject: "apple-jordan" },
    },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const addedAt = new Date("2026-11-18T19:00:00.000Z");

const importantDateNumbered = (n: number): ImportantDate => ({
  id: ImportantDateId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  kind: "birthday",
  title: `Friend ${n}`,
  month: 5,
  day: 1,
  addedAt,
});

const momsBirthday: ImportantDate = {
  id: ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  kind: "birthday",
  title: "Mom",
  month: 3,
  day: 3,
  addedAt,
};

const wedding: ImportantDate = {
  id: ImportantDateId.parse("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"),
  kind: "anniversary",
  title: "Wedding",
  month: 6,
  day: 12,
  year: 2019,
  addedAt: new Date("2026-11-19T08:15:00.000Z"),
};

const jordansMovingDay: ImportantDate = {
  id: ImportantDateId.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"),
  kind: "custom",
  title: "Moving day",
  month: 1,
  day: 9,
  year: 2027,
  addedAt,
};

const byTitle = (importantDates: readonly ImportantDate[]) =>
  [...importantDates].sort((a, b) => a.title.localeCompare(b.title));

export const describeImportantDatesRepository = (
  name: string,
  makeRepository: (households: readonly Household[]) => Promise<ImportantDatesRepository>,
) => {
  describe(`ImportantDatesRepository: ${name}`, () => {
    const withImportantDates = async (
      ...importantDates: readonly (readonly [Household, ImportantDate])[]
    ) => {
      const repository = await makeRepository([alexAndSam, jordanAndRiley]);
      for (const [household, importantDate] of importantDates) {
        const added = await repository.add(household.id, {
          importantDate,
          householdHoldsAtMost: MAX_IMPORTANT_DATES,
        });
        if (!added.ok) throw new Error(added.error);
      }
      return repository;
    };

    it("has no dates for a Household that hasn't added any", async () => {
      const repository = await withImportantDates();

      expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([]);
    });

    it("keeps each Household's dates apart from other Households'", async () => {
      const repository = await withImportantDates(
        [alexAndSam, momsBirthday],
        [alexAndSam, wedding],
        [jordanAndRiley, jordansMovingDay],
      );

      expect(byTitle(await repository.importantDatesOf(alexAndSam.id))).toEqual([
        momsBirthday,
        wedding,
      ]);
      expect(await repository.importantDatesOf(jordanAndRiley.id)).toEqual([jordansMovingDay]);
    });

    it("replaces a date's kind, title, day and year, keeping when it was added", async () => {
      const repository = await withImportantDates([alexAndSam, wedding]);

      expect(
        await repository.replace(alexAndSam.id, {
          id: wedding.id,
          kind: "birthday",
          title: "Sam",
          month: 2,
          day: 29,
          addedAt: new Date("2030-01-01T00:00:00.000Z"),
        }),
      ).toBe("matched");

      expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([
        { id: wedding.id, kind: "birthday", title: "Sam", month: 2, day: 29, addedAt: wedding.addedAt },
      ]);
    });

    it("removes a date, and reports removing it again as missed", async () => {
      const repository = await withImportantDates([alexAndSam, momsBirthday], [alexAndSam, wedding]);

      expect(await repository.remove(alexAndSam.id, momsBirthday.id)).toBe("matched");
      expect(await repository.remove(alexAndSam.id, momsBirthday.id)).toBe("missed");

      expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([wedding]);
    });

    it("never reaches another Household's date", async () => {
      const repository = await withImportantDates([jordanAndRiley, jordansMovingDay]);

      expect(
        await repository.replace(alexAndSam.id, { ...jordansMovingDay, title: "Changed" }),
      ).toBe("missed");
      expect(await repository.remove(alexAndSam.id, jordansMovingDay.id)).toBe("missed");

      expect(await repository.importantDatesOf(jordanAndRiley.id)).toEqual([jordansMovingDay]);
    });

    it("reports replacing a date that's gone as missed", async () => {
      const repository = await withImportantDates([alexAndSam, momsBirthday]);
      await repository.remove(alexAndSam.id, momsBirthday.id);

      expect(await repository.replace(alexAndSam.id, momsBirthday)).toBe("missed");
      expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([]);
    });

    it("stores a date only while the Household holds fewer than the addition allows", async () => {
      const repository = await withImportantDates([alexAndSam, momsBirthday], [alexAndSam, wedding]);

      const added = await repository.add(alexAndSam.id, {
        importantDate: importantDateNumbered(7),
        householdHoldsAtMost: 2,
      });

      expect(added).toEqual({ ok: false, error: "too-many-important-dates" });
      expect(await repository.importantDatesOf(alexAndSam.id)).toHaveLength(2);
    });

    it("counts only the Household's own dates toward its limit", async () => {
      const repository = await withImportantDates([jordanAndRiley, jordansMovingDay]);

      expect(
        await repository.add(alexAndSam.id, { importantDate: momsBirthday, householdHoldsAtMost: 1 }),
      ).toEqual({ ok: true, value: undefined });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await withImportantDates([alexAndSam, momsBirthday]);

      const racing = await Promise.all(
        [7, 8, 9, 10].map((n) =>
          repository.add(alexAndSam.id, {
            importantDate: importantDateNumbered(n),
            householdHoldsAtMost: 2,
          }),
        ),
      );

      expect(racing.filter(({ ok }) => ok)).toHaveLength(1);
      expect(await repository.importantDatesOf(alexAndSam.id)).toHaveLength(2);
    });

    it("deletes every date of a Household, leaving other Households' alone, and again without complaint", async () => {
      const repository = await withImportantDates(
        [alexAndSam, momsBirthday],
        [alexAndSam, wedding],
        [jordanAndRiley, jordansMovingDay],
      );

      await repository.deleteHouseholdImportantDates(alexAndSam.id);
      await repository.deleteHouseholdImportantDates(alexAndSam.id);

      expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([]);
      expect(await repository.importantDatesOf(jordanAndRiley.id)).toEqual([jordansMovingDay]);
    });
  });
};
