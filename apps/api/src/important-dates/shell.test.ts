import {
  HouseholdId,
  ImportantDateId,
  MAX_IMPORTANT_DATES,
  MemberId,
  type NewImportantDate,
} from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeImportantDatesRepository } from "./fake-important-dates-repository";
import { makeImportantDates } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const stranger = { provider: "apple", subject: "apple-stranger" } as const;

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", identity: sam },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"), name: "Jordan", identity: jordan },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const now = new Date("2026-11-20T09:30:00.000Z");

const momsBirthday = { kind: "birthday", title: "Mom", month: 3, day: 3 } as const;
const wedding = { kind: "anniversary", title: "Wedding", month: 6, day: 12, year: 2019 } as const;
const missingId = ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");

const makeTestImportantDates = () => {
  const importantDatesRepository = makeFakeImportantDatesRepository();
  const importantDates = makeImportantDates({
    households: makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]),
    importantDatesRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
  });

  const add = async (
    identity: typeof alex | typeof sam | typeof jordan,
    date: NewImportantDate = momsBirthday,
  ) => {
    const added = await importantDates.addImportantDateFor(identity, date);
    if (!added.ok) throw new Error(added.error);
    return added.value;
  };

  const titlesFor = async (identity: typeof alex | typeof sam | typeof jordan) => {
    const listed = await importantDates.listImportantDatesFor(identity);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.importantDates.map(({ title }) => title);
  };

  return { importantDates, importantDatesRepository, add, titlesFor };
};

describe("ImportantDates", () => {
  it("adds dates the whole Household shares", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();

    const added = await importantDates.addImportantDateFor(alex, momsBirthday);
    await add(sam, wedding);

    expect(added).toEqual({ ok: true, value: { id: expect.any(String), ...momsBirthday } });
    expect(await titlesFor(alex)).toEqual(["Mom", "Wedding"]);
    expect(await titlesFor(sam)).toEqual(["Mom", "Wedding"]);
  });

  it("edits a date any Member of the Household added", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const added = await add(alex, wedding);

    const edited = await importantDates.editImportantDateFor(sam, added.id, {
      ...wedding,
      title: "Our wedding",
    });

    expect(edited).toEqual({ ok: true, value: { ...added, title: "Our wedding" } });
    expect(await titlesFor(alex)).toEqual(["Our wedding"]);
  });

  it("removes a date", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const mom = await add(alex);
    await add(alex, wedding);

    expect(await importantDates.removeImportantDateFor(sam, mom.id)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await titlesFor(alex)).toEqual(["Wedding"]);
  });

  it("never edits or removes another Household's date", async () => {
    const { importantDates, add, titlesFor } = makeTestImportantDates();
    const jordans = await add(jordan);

    expect(await importantDates.editImportantDateFor(alex, jordans.id, wedding)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
    expect(await importantDates.removeImportantDateFor(alex, jordans.id)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
    expect(await titlesFor(jordan)).toEqual(["Mom"]);
  });

  it("reports a date that isn't there", async () => {
    const { importantDates } = makeTestImportantDates();

    expect(await importantDates.removeImportantDateFor(alex, missingId)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });

  it("refuses a date past the Household's limit", async () => {
    const { importantDates, add, importantDatesRepository } = makeTestImportantDates();
    for (let i = 0; i < MAX_IMPORTANT_DATES; i++) await add(alex);

    expect(await importantDates.addImportantDateFor(sam, wedding)).toEqual({
      ok: false,
      error: "too-many-important-dates",
    });
    expect(await importantDatesRepository.importantDatesOf(alexAndSam.id)).toHaveLength(
      MAX_IMPORTANT_DATES,
    );
  });

  it("answers household-not-set-up for someone without a Household", async () => {
    const { importantDates } = makeTestImportantDates();

    expect(await importantDates.listImportantDatesFor(stranger)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.addImportantDateFor(stranger, momsBirthday)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.editImportantDateFor(stranger, missingId, momsBirthday)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await importantDates.removeImportantDateFor(stranger, missingId)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});
