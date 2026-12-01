import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const meetingsRepository = makePostgresMeetingsRepository(db);
  for (const meeting of meetingsSummarized) await meetingsRepository.add(meeting);
  return makePostgresSummariesRepository(db);
});

describe("SummariesRepository: Postgres, keeping each Summary in its Meeting's Household", () => {
  it("refuses a Summary that names a Meeting of another Household", async () => {
    await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
    const meetingsRepository = makePostgresMeetingsRepository(db);
    const [alexAndSamsMeeting] = meetingsSummarized;
    if (!alexAndSamsMeeting) throw new Error("A Meeting to summarize");
    await meetingsRepository.add(alexAndSamsMeeting);

    const saving = makePostgresSummariesRepository(db).save({
      householdId: jordanAndRiley.id,
      meetingId: alexAndSamsMeeting.id,
      summarizedAt: new Date("2026-11-20T18:00:00.000Z"),
      transcript: { segments: [] },
      decisions: [],
      actionItems: [],
      memories: [],
    });

    await expect(saving).rejects.toThrow(/summaries_meeting_fkey/);
  });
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
