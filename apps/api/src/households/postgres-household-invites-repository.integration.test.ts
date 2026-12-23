import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { err, JOIN_CODE_LENGTH, ok, type Result } from "@kin/shared";
import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, samId } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { formatJoinCode, joinCodeFrom } from "./household-invites-core";
import { describeHouseholdInvitesRepository } from "./household-invites-repository.shared-suite";
import { makePostgresHouseholdInvitesRepository } from "./postgres-household-invites-repository";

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

describeHouseholdInvitesRepository("Postgres", async (households) => ({
  householdsRepository: await storeHouseholds(db, households),
  householdInvitesRepository: makePostgresHouseholdInvitesRepository(db),
}));

const joinCode = joinCodeFrom(Uint8Array.from([7, 19, 4, 23, 20, 0, 1, 29, 17, 24]));
const inviteForSam = {
  householdId: alexAndSam.id,
  memberId: samId,
  expiresAt: new Date("2026-12-30T18:00:00.000Z"),
};

const statementsWaitingForALock = async () => {
  const { rows } = await sql<{ waiting: number }>`
    select count(*)::int as waiting from pg_stat_activity where wait_event_type = 'Lock'`.execute(db);
  return rows[0]?.waiting;
};

type Outcome = Promise<Result<void, string> | void>;

const queuedBehindSamsLock = async (...operations: readonly (() => Outcome)[]) => {
  const { underWay } = await db.transaction().execute(async (trx) => {
    await trx.selectFrom("members").select("id").where("id", "=", samId).forUpdate().execute();
    const started: Outcome[] = [];
    for (const operation of operations) {
      started.push(operation());
      await expect.poll(statementsWaitingForALock).toBe(started.length);
    }
    return { underWay: started };
  });
  return Promise.all(underWay);
};

const redeemAndRivals = async () => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam]);
  const invites = makePostgresHouseholdInvitesRepository(db);
  await invites.replace(inviteForSam, joinCode);
  return {
    redeem: () => invites.redeem(joinCode, { provider: "apple", subject: "one" }),
    redeemAgain: () => invites.redeem(joinCode, { provider: "apple", subject: "two" }),
    replace: () => invites.replace(inviteForSam, joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH))),
    deleteHousehold: () => householdsRepository.deleteHousehold(alexAndSam.id),
  };
};

it("lets one person in when two redeems are both under way before either finishes", async () => {
  const { redeem, redeemAgain } = await redeemAndRivals();

  expect(await queuedBehindSamsLock(redeem, redeemAgain)).toEqual([ok(undefined), err("join-code-not-valid")]);
});

it("lets the first of a redeem and a new invite win when both are under way", async () => {
  const first = await redeemAndRivals();
  expect(await queuedBehindSamsLock(first.redeem, first.replace)).toEqual([
    ok(undefined),
    err("member-already-linked"),
  ]);

  const second = await redeemAndRivals();
  expect(await queuedBehindSamsLock(second.replace, second.redeem)).toEqual([
    ok(undefined),
    err("join-code-not-valid"),
  ]);
});

it("refuses a redeem that waits behind the Household's deletion", async () => {
  const { deleteHousehold, redeem } = await redeemAndRivals();

  expect(await queuedBehindSamsLock(deleteHousehold, redeem)).toEqual([undefined, err("join-code-not-valid")]);
});

it("deletes the Household after a redeem that was under way first", async () => {
  const { redeem, deleteHousehold } = await redeemAndRivals();

  expect(await queuedBehindSamsLock(redeem, deleteHousehold)).toEqual([ok(undefined), undefined]);
});

it("ties an invite to its Household only through its Member, so a deletion reaches the Member first", async () => {
  const { rows } = await sql<{ referenced: string }>`
    select confrelid::regclass::text as referenced from pg_constraint
    where conrelid = 'household_invites'::regclass and contype = 'f'`.execute(db);

  expect(rows).toEqual([{ referenced: "members" }]);
});

// Reads the table directly: "store only a hash" is a property of the stored
// data, which the repository's own interface can't show.
it("stores no join code, as typed or as shown", async () => {
  await storeHouseholds(db, [alexAndSam]);
  await makePostgresHouseholdInvitesRepository(db).replace(inviteForSam, joinCode);

  const rows = JSON.stringify(await db.selectFrom("household_invites").selectAll().execute());
  expect(rows).not.toContain(joinCode);
  expect(rows).not.toContain(formatJoinCode(joinCode));
});
