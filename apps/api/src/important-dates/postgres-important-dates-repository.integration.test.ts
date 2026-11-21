import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { ImportantDateId } from "@kin/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Household } from "../households/core";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, jordanAndRiley } from "../testing/households";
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

const storeHouseholds = async (households: readonly Household[]) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
};

describeImportantDatesRepository("Postgres", async (households) => {
  await storeHouseholds(households);
  return makePostgresImportantDatesRepository(db);
});

it("refuses a custom date stored without its year", async () => {
  await storeHouseholds([alexAndSam, jordanAndRiley]);

  await expect(
    sql`insert into important_dates (id, household_id, kind, title, month, day, added_at)
      values ('1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9', ${alexAndSam.id}, 'custom', 'Moved in', 1, 9, now())`.execute(
      db,
    ),
  ).rejects.toThrow(/important_dates_custom_has_year/);
});

it("goes with its Household when the Household is deleted", async () => {
  await storeHouseholds([alexAndSam]);
  const repository = makePostgresImportantDatesRepository(db);
  await repository.add(alexAndSam.id, {
    importantDate: {
      id: ImportantDateId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
      kind: "birthday",
      title: "Mom",
      month: 3,
      day: 3,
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
