import { ActionItemId } from "@kin/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makePostgresActionItemsRepository } from "../action-items/postgres-action-items-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { processingLease } from "../meetings/core";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, alexIdentity, jordanAndRiley, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recordingVersion } from "../testing/recording";
import { summaryFixture } from "../testing/summaries";
import { storeHouseholds } from "../testing/postgres-households";
import { summariesExportSection, summariesOwnerSubject } from "./household-data-subject";
import { makePostgresSummariesRepository } from "./postgres-summaries-repository";
import { makeSummaries } from "./shell";
import { describeSummariesRepository, storeMeetingsBeingSummarized } from "./summaries-repository.shared-suite";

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
  await storeMeetingsBeingSummarized(meetingsRepository);
  return {
    meetingsRepository,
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

it("names the owner chosen for an ActionItem in a Summary stored before owners could be chosen, leaving what's stored", async () => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam]);
  const lookAtCabins = "2a000000-0000-4000-8000-000000000001";
  const stored = {
    decisions: [],
    actionItems: [{ id: lookAtCabins, text: "Look at cabins", owner: { kind: "speaker", speaker: "Speaker 2" }, dueOn: null }],
    memories: [],
  };
  await sql`insert into meetings (id, household_id, status, started_at)
    values (${firstMeetingId}, ${alexAndSam.id}, 'summarized', '2026-11-20T17:00:00Z')`.execute(db);
  await sql`insert into summaries (meeting_id, household_id, summarized_at, transcript, items)
    values (${firstMeetingId}, ${alexAndSam.id}, '2026-11-20T18:00:00Z', '{"segments": []}', ${JSON.stringify(stored)})`.execute(db);
  const actionItemsRepository = makePostgresActionItemsRepository(db);
  const summaries = makeSummaries({
    householdsRepository,
    meetingsRepository: makePostgresMeetingsRepository(db),
    summariesRepository: makePostgresSummariesRepository(db),
    actionItemsRepository,
  });
  const ownerShown = async () => {
    const shown = await summaries.summaryFor(alexIdentity, firstMeetingId);
    return shown.ok && shown.value.actionItems[0]?.owner;
  };
  expect(await ownerShown()).toEqual({ kind: "speaker", speaker: "Speaker 2" });

  await actionItemsRepository.chooseOwner(alexAndSam.id, { id: ActionItemId.parse(lookAtCabins), memberId: samId });

  expect(await ownerShown()).toEqual({ kind: "member", memberId: samId });
  const { rows } = await sql<{ items: unknown }>`select items from summaries`.execute(db);
  expect(rows).toEqual([{ items: stored }]);
});

describe("SummariesRepository: Postgres, while another run reclaims the Meeting", () => {
  const untilASaveWaitsOnALock = async () => {
    for (let looks = 0; looks < 250; looks += 1) {
      const { rows } = await sql<{ waiting: string }>`
        select count(*) as waiting from pg_stat_activity
        where wait_event_type = 'Lock' and query like '%insert into summaries%'`.execute(db);
      if (Number(rows[0]?.waiting) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("No save waited on the reclaim's lock");
  };

  it("waits for a reclaim under way, then stores nothing under the lease it took away", async () => {
    await storeHouseholds(db, [alexAndSam]);
    const meetingsRepository = makePostgresMeetingsRepository(db);
    const meeting = { id: firstMeetingId, householdId: alexAndSam.id, status: "in-progress", startedAt: new Date() } as const;
    await meetingsRepository.add(meeting);
    await meetingsRepository.markUploaded(alexAndSam.id, firstMeetingId, recordingVersion);
    const lease = processingLease(new Date("2026-11-20T18:00:00.000Z"));
    await meetingsRepository.startProcessing(alexAndSam.id, firstMeetingId, lease);
    const repository = makePostgresSummariesRepository(db);
    let saving: ReturnType<typeof repository.save> | undefined;

    await db.transaction().execute(async (trx) => {
      await makePostgresMeetingsRepository(trx).startProcessing(alexAndSam.id, firstMeetingId, processingLease(lease.until));
      saving = repository.save(summaryFixture(meeting, "2026-11-20T18:30:00.000Z", 1), lease);
      await untilASaveWaitsOnALock();
    });

    expect(await saving).toEqual({ ok: false, error: "lease-lost" });
    expect(await repository.find(alexAndSam.id, firstMeetingId)).toBeUndefined();
  });
});
