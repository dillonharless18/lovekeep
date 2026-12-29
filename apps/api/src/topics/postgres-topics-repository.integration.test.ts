import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { MAX_OPEN_TOPICS, TopicId } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, alexIdentity, jordanAndRiley, samIdentity } from "../testing/households";
import { statementsWaitingForALock } from "../testing/postgres-locks";
import { storeHouseholds } from "../testing/postgres-households";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";
import { makePostgresTopicsRepository } from "./postgres-topics-repository";
import { describeTopicsRepository } from "./topics-repository.shared-suite";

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

describeTopicsRepository("Postgres", async (households) => {
  await storeHouseholds(db, households);
  return makePostgresTopicsRepository(db);
});

it("refuses a Topic whose author is a Member of another Household", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const [jordan] = jordanAndRiley.members;

  await expect(
    makePostgresTopicsRepository(db).add(alexAndSam.id, {
      topic: {
        id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
        author: jordan.id,
        text: "Not my Household",
        privateSince: null,
        position: 0,
        addedAt: new Date("2026-11-20T09:30:00.000Z"),
      },
      addedBy: alexIdentity,
      inboxHoldsAtMost: MAX_OPEN_TOPICS,
    }),
  ).rejects.toThrow(/topics_author_fkey/);
});

it("reads a Topic an older API made private, saying nothing of since when, as private since it was added", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const repository = makePostgresTopicsRepository(db);
  const [alex, sam] = alexAndSam.members;
  const addedAt = new Date("2026-11-20T09:30:00.000Z");
  const daycare = {
    id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
    author: alex.id,
    text: "Daycare costs",
    privateSince: null,
    position: 0,
    addedAt,
  };
  await repository.add(alexAndSam.id, { topic: daycare, addedBy: alexIdentity, inboxHoldsAtMost: MAX_OPEN_TOPICS });
  await sql`update topics set private = true where id = ${daycare.id}`.execute(db);
  const samOnce = (revealedUpTo: Date) => ({ member: sam.id, identity: samIdentity, revealedUpTo });

  expect(await repository.topicsOf(alexAndSam.id)).toEqual([{ ...daycare, privateSince: addedAt }]);
  expect(await repository.remove(alexAndSam.id, samOnce(new Date(addedAt.getTime() - 1)), daycare.id)).toBe("missed");
  expect(await repository.remove(alexAndSam.id, samOnce(addedAt), daycare.id)).toBe("matched");
});

it("moves nothing in a reorder that waited for a Topic in it to be made private", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const repository = makePostgresTopicsRepository(db);
  const [alex, sam] = alexAndSam.members;
  const addedAt = new Date("2026-11-20T09:30:00.000Z");
  const topic = (id: string, position: number) => ({
    id: TopicId.parse(id),
    author: alex.id,
    text: "Daycare costs",
    privateSince: null,
    position,
    addedAt,
  });
  const first = topic("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9", 0);
  const second = topic("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d", 1);
  for (const each of [first, second]) {
    await repository.add(alexAndSam.id, { topic: each, addedBy: alexIdentity, inboxHoldsAtMost: MAX_OPEN_TOPICS });
  }

  const { reorder } = await db.transaction().execute(async (trx) => {
    const switched = { id: second.id, privateSince: new Date("2026-11-20T10:15:00.000Z") };
    await makePostgresTopicsRepository(trx).update(alexAndSam.id, { member: alex.id, identity: alexIdentity, revealedUpTo: addedAt }, switched);
    const waiting = repository.setPositions(alexAndSam.id, { member: sam.id, identity: samIdentity, revealedUpTo: addedAt }, {
      order: [second.id, first.id],
      positions: [{ id: second.id, position: 0 }, { id: first.id, position: 1 }],
    });
    await expect.poll(() => statementsWaitingForALock(db)).toBe(1);
    return { reorder: waiting };
  });

  expect(await reorder).toBe("missed");
  const stored = await repository.topicsOf(alexAndSam.id);
  expect(stored.find(({ id }) => id === first.id)?.position).toBe(0);
  expect(stored.find(({ id }) => id === second.id)?.position).toBe(1);
});

describeHouseholdDataOwner(
  "Topics over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return topicsOwnerSubject({
      householdsRepository: makePostgresHouseholdsRepository(db),
      topicsRepository: makePostgresTopicsRepository(db),
    });
  },
  topicsExportSection,
);
