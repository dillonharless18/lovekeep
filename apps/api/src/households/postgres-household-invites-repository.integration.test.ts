import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { err, formatJoinCode, JOIN_CODE_LENGTH, joinCodeFrom, ok, WaitingJoinId, type Result } from "@lovekeep/shared";
import { sql, type Kysely, type Transaction } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { alexAndSam, jordanAndRiley, rileyId, samId } from "../testing/households";
import { statementsWaitingForALock } from "../testing/postgres-locks";
import { storeHouseholds } from "../testing/postgres-households";
import { describeHouseholdDataOwner } from "./household-data-owner.shared-suite";
import type { WaitingJoin } from "./household-invites-core";
import { describeHouseholdInvitesRepository } from "./household-invites-repository.shared-suite";
import { makePostgresHouseholdInvitesRepository } from "./postgres-household-invites-repository";
import { waitingJoinsExportSection, waitingJoinsOwnerSubject } from "./waiting-joins-data-subject";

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
  linkMember: async (householdId, memberId, { provider, subject }) => {
    await db
      .updateTable("members")
      .set({ identity_provider: provider, identity_subject: subject })
      .where("household_id", "=", householdId)
      .where("id", "=", memberId)
      .execute();
  },
}));

describeHouseholdDataOwner(
  "waiting joins over Postgres",
  async () =>
    waitingJoinsOwnerSubject({
      householdsRepository: await storeHouseholds(db, []),
      householdInvitesRepository: makePostgresHouseholdInvitesRepository(db),
    }),
  waitingJoinsExportSection,
);

const joinCode = joinCodeFrom(Uint8Array.from([7, 19, 4, 23, 20, 0, 1, 29, 17, 24]));
const rileysCode = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(2));
const inviteForSam = {
  householdId: alexAndSam.id,
  memberId: samId,
  expiresAt: new Date("2026-12-30T18:00:00.000Z"),
};
const inviteForRiley = { ...inviteForSam, householdId: jordanAndRiley.id, memberId: rileyId };

type Outcome = Promise<Result<void, string> | void>;

const lockSam = (trx: Transaction<Database>) =>
  trx.selectFrom("members").select("id").where("id", "=", samId).forUpdate().execute();

const lockSamsInvite = (trx: Transaction<Database>) =>
  trx.selectFrom("household_invites").select("member_id").where("member_id", "=", samId).forUpdate().execute();

const queuedBehind = async (
  lock: (trx: Transaction<Database>) => Promise<unknown>,
  operations: readonly (() => Outcome)[],
) => {
  const { underWay } = await db.transaction().execute(async (trx) => {
    await lock(trx);
    const started: Outcome[] = [];
    for (const operation of operations) {
      started.push(operation());
      await expect.poll(() => statementsWaitingForALock(db), { timeout: 5_000 }).toBe(started.length);
    }
    return { underWay: started };
  });
  return Promise.all(underWay);
};

const queuedBehindSamsLock = (...operations: readonly (() => Outcome)[]) => queuedBehind(lockSam, operations);

const whileInvitesAreLocked = <Outcome>(operation: () => Promise<Outcome>) =>
  db.transaction().execute(async (trx) => {
    await trx.selectFrom("household_invites").select("member_id").forUpdate().execute();
    return operation();
  });

const waitingJoin = (subject: string, id: string): WaitingJoin => ({
  id: WaitingJoinId.parse(id),
  joiner: { provider: "apple", subject },
  redeemedAt: new Date("2026-12-24T18:00:00.000Z"),
});
const firstJoin = waitingJoin("one", "00000000-0000-4000-8000-000000000001");
const secondJoin = waitingJoin("two", "00000000-0000-4000-8000-000000000002");

const invitedSam = async () => {
  const householdsRepository = await storeHouseholds(db, [alexAndSam]);
  const invites = makePostgresHouseholdInvitesRepository(db);
  await invites.replace(inviteForSam, joinCode);
  return {
    redeem: () => invites.redeem(joinCode, firstJoin),
    redeemAsAnother: () => invites.redeem(joinCode, secondJoin),
    confirm: () => invites.confirm(alexAndSam.id, firstJoin.id, firstJoin.redeemedAt),
    decline: () => invites.decline(alexAndSam.id, firstJoin.id),
    cancel: () => invites.cancel(alexAndSam.id),
    findInvite: () => invites.findByHousehold(alexAndSam.id),
    replace: () => invites.replace(inviteForSam, joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH))),
    deleteHousehold: () => householdsRepository.deleteHousehold(alexAndSam.id),
  };
};

const samWaiting = async () => {
  const operations = await invitedSam();
  await operations.redeem();
  return operations;
};

it("keeps one person waiting when two redeems are both under way before either finishes", async () => {
  const { redeem, redeemAsAnother } = await invitedSam();

  expect(await queuedBehindSamsLock(redeem, redeemAsAnother)).toEqual([ok(undefined), err("join-code-not-valid")]);
});

it("refuses a redeem that waits behind a new invite or the Household's deletion", async () => {
  const first = await invitedSam();
  expect(await queuedBehindSamsLock(first.replace, first.redeem)).toEqual([ok(undefined), err("join-code-not-valid")]);

  const second = await invitedSam();
  expect(await queuedBehindSamsLock(second.deleteHousehold, second.redeem)).toEqual([
    undefined,
    err("join-code-not-valid"),
  ]);
});

it("answers a code nobody holds without waiting for any invite, its joiner's own expired one included", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const invites = makePostgresHouseholdInvitesRepository(db);
  await invites.replace(inviteForRiley, rileysCode);
  await invites.redeem(rileysCode, firstJoin);
  const onceExpired = { ...secondJoin, joiner: firstJoin.joiner, redeemedAt: inviteForSam.expiresAt };

  expect(await whileInvitesAreLocked(() => invites.redeem(joinCode, onceExpired))).toEqual(err("join-code-not-valid"));

  await invites.replace(inviteForSam, joinCode);
  expect(await invites.findByJoinCode(joinCode)).toEqual(inviteForSam);
  expect((await invites.findByJoinCode(rileysCode))?.waitingJoin).toEqual(firstJoin);
});

it("answers two people who redeem each other's expired invites without either holding an invite", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const invites = makePostgresHouseholdInvitesRepository(db);
  await invites.replace(inviteForSam, joinCode);
  await invites.replace(inviteForRiley, rileysCode);
  await invites.redeem(joinCode, firstJoin);
  await invites.redeem(rileysCode, secondJoin);
  const redeemedAt = inviteForSam.expiresAt;

  const redeemed = await whileInvitesAreLocked(() =>
    Promise.all([
      invites.redeem(rileysCode, { ...firstJoin, redeemedAt }),
      invites.redeem(joinCode, { ...secondJoin, redeemedAt }),
    ]),
  );

  expect(redeemed).toEqual([err("join-code-not-valid"), err("join-code-not-valid")]);
  expect((await invites.findByJoinCode(joinCode))?.waitingJoin).toEqual(firstJoin);
  expect((await invites.findByJoinCode(rileysCode))?.waitingJoin).toEqual(secondJoin);
});

it("ends the invite whether a cancel or a redeem comes first when both are under way", async () => {
  const cancelledLast = await invitedSam();
  expect(await queuedBehind(lockSamsInvite, [cancelledLast.redeem, cancelledLast.cancel])).toEqual([
    ok(undefined),
    ok(undefined),
  ]);
  expect(await cancelledLast.findInvite()).toBeUndefined();

  const cancelledFirst = await invitedSam();
  expect(await queuedBehind(lockSamsInvite, [cancelledFirst.cancel, cancelledFirst.redeem])).toEqual([
    ok(undefined),
    err("join-code-not-valid"),
  ]);
  expect(await cancelledFirst.findInvite()).toBeUndefined();
});

it("leaves the next person waiting when a confirm fails for a joiner linked elsewhere", async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
  const invites = makePostgresHouseholdInvitesRepository(db);
  await invites.replace(inviteForSam, joinCode);
  await invites.redeem(joinCode, firstJoin);
  const linkFirstJoinerToRiley = (trx: Transaction<Database>) =>
    trx
      .updateTable("members")
      .set({ identity_provider: firstJoin.joiner.provider, identity_subject: firstJoin.joiner.subject })
      .where("id", "=", rileyId)
      .execute();
  const letSecondJoinerWaitInstead = async () => {
    await db
      .updateTable("household_invites")
      .set({
        waiting_join_id: secondJoin.id,
        joiner_provider: secondJoin.joiner.provider,
        joiner_subject: secondJoin.joiner.subject,
        redeemed_at: secondJoin.redeemedAt,
      })
      .where("household_id", "=", alexAndSam.id)
      .execute();
  };

  const [confirmed] = await queuedBehind(linkFirstJoinerToRiley, [
    () => invites.confirm(alexAndSam.id, firstJoin.id, firstJoin.redeemedAt),
    letSecondJoinerWaitInstead,
  ]);

  expect(confirmed).toEqual(err("identity-already-linked"));
  expect((await invites.findByJoinCode(joinCode))?.waitingJoin).toEqual(secondJoin);
});

it("links once when two confirms are both under way before either finishes", async () => {
  const { confirm } = await samWaiting();

  expect(await queuedBehindSamsLock(confirm, confirm)).toEqual([ok(undefined), err("no-waiting-join")]);
});

it("lets the first of a confirm and a new invite win when both are under way", async () => {
  const first = await samWaiting();
  expect(await queuedBehindSamsLock(first.confirm, first.replace)).toEqual([
    ok(undefined),
    err("member-already-linked"),
  ]);

  const second = await samWaiting();
  expect(await queuedBehindSamsLock(second.replace, second.confirm)).toEqual([ok(undefined), err("no-waiting-join")]);
});

it("lets the first of a confirm and a decline win when both are under way", async () => {
  const first = await samWaiting();
  expect(await queuedBehind(lockSamsInvite, [first.confirm, first.decline])).toEqual([
    ok(undefined),
    err("no-waiting-join"),
  ]);

  const second = await samWaiting();
  expect(await queuedBehind(lockSamsInvite, [second.decline, second.confirm])).toEqual([
    ok(undefined),
    err("no-waiting-join"),
  ]);
});

it("deletes the Household whether a redeem or a confirm is under way before or after", async () => {
  const redeemed = await invitedSam();
  expect(await queuedBehindSamsLock(redeemed.redeem, redeemed.deleteHousehold)).toEqual([ok(undefined), undefined]);

  const confirmed = await samWaiting();
  expect(await queuedBehindSamsLock(confirmed.confirm, confirmed.deleteHousehold)).toEqual([ok(undefined), undefined]);

  const tooLate = await samWaiting();
  expect(await queuedBehindSamsLock(tooLate.deleteHousehold, tooLate.confirm)).toEqual([
    undefined,
    err("no-waiting-join"),
  ]);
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
