import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { summariesExportSection, summariesOwnerSubject } from "./household-data-subject";
import { makePostgresSummariesRepository } from "./postgres-summaries-repository";
import { describeSummariesRepository, meetingsSummarized } from "./summaries-repository.shared-suite";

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

describeSummariesRepository("Postgres", async () => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const meetingsRepository = makePostgresMeetingsRepository(db);
  for (const meeting of meetingsSummarized) await meetingsRepository.add(meeting);
  return {
    repository: makePostgresSummariesRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
  };
});

describeHouseholdDataOwner(
  "Summaries over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return summariesOwnerSubject({
      householdsRepository: makePostgresHouseholdsRepository(db),
      meetingsRepository: makePostgresMeetingsRepository(db),
      summariesRepository: makePostgresSummariesRepository(db),
    });
  },
  summariesExportSection,
);
