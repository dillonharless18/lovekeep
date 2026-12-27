import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DEFAULT_LEAD_TIME_DAYS, ImportantDateId } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { importantDatesExportSection, importantDatesOwnerSubject } from "./household-data-subject";
import { describeImportantDatesRepository } from "./important-dates-repository.shared-suite";
import { makePostgresImportantDatesRepository } from "./postgres-important-dates-repository";

let container: StartedPostgreSqlContainer;
let db: Kysely<Database>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
  db = connectDatabase(container.getConnectionUri());
  await migrateToLatest(db);
});

afterAll(async () => {
  await db?.destroy();
  await container?.stop();
});

describeImportantDatesRepository("Postgres", async (households) => {
  await storeHouseholds(db, households);
  return makePostgresImportantDatesRepository(db);
});

it("refuses a custom date stored without its year", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);

  await expect(
    sql`insert into important_dates (id, household_id, kind, title, month, day, added_at)
      values ('1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9', ${alexAndSam.id}, 'custom', 'Moved in', 1, 9, now())`.execute(
      db,
    ),
  ).rejects.toThrow(/important_dates_custom_has_year/);
});

it("reads a date stored before lead times as reminding two weeks ahead", async () => {
  await storeHouseholds(db, [alexAndSam]);
  await sql`insert into important_dates (id, household_id, kind, title, month, day, added_at)
    values ('1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9', ${alexAndSam.id}, 'birthday', 'Mom', 3, 3, now())`.execute(db);

  const [stored] = await makePostgresImportantDatesRepository(db).importantDatesOf(alexAndSam.id);

  expect(stored?.leadTimeDays).toBe(DEFAULT_LEAD_TIME_DAYS);
});

it("refuses a lead time Lovekeep doesn't offer", async () => {
  await storeHouseholds(db, [alexAndSam]);

  await expect(
    sql`insert into important_dates (id, household_id, kind, title, month, day, lead_time_days, added_at)
      values ('2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d', ${alexAndSam.id}, 'birthday', 'Mom', 3, 3, 10, now())`.execute(db),
  ).rejects.toThrow(/lead_time_days/);
});

it("goes with its Household when the Household is deleted", async () => {
  await storeHouseholds(db, [alexAndSam]);
  const repository = makePostgresImportantDatesRepository(db);
  await repository.add(alexAndSam.id, {
    importantDate: {
      id: ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
      kind: "birthday",
      title: "Mom",
      month: 3,
      day: 3,
      leadTimeDays: 14,
      addedAt: new Date("2026-11-20T09:30:00.000Z"),
    },
    householdHoldsAtMost: 1,
  });
  expect(await repository.importantDatesOf(alexAndSam.id)).toHaveLength(1);

  await makePostgresHouseholdsRepository(db).deleteHousehold(alexAndSam.id);

  expect(await repository.importantDatesOf(alexAndSam.id)).toEqual([]);
});

describeHouseholdDataOwner(
  "ImportantDates over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return importantDatesOwnerSubject({
      householdsRepository: makePostgresHouseholdsRepository(db),
      importantDatesRepository: makePostgresImportantDatesRepository(db),
    });
  },
  importantDatesExportSection,
);
