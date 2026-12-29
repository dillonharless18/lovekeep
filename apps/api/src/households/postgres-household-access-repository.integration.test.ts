import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { DeviceToken, err, JOIN_CODE_LENGTH, joinCodeFrom, ok, TopicId, WaitingJoinId, type Result } from "@lovekeep/shared";
import type { Kysely, Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import {
  alexAndSam,
  alexAndSamLinked,
  alexId,
  alexIdentity,
  jordanAndRiley,
  rileyId,
  robinId,
  samId,
  samIdentity,
} from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { queuedBehind } from "../testing/postgres-locks";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import type { Household } from "./core";
import { describeHouseholdAccessRepository } from "./household-access-repository.shared-suite";
import { makePostgresHouseholdAccessRepository } from "./postgres-household-access-repository";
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

const storedWith = async (households: readonly Household[]) => {
  await db.deleteFrom("sessions").execute();
  return {
    householdsRepository: await storeHouseholds(db, households),
    householdAccessRepository: makePostgresHouseholdAccessRepository(db),
    householdInvitesRepository: makePostgresHouseholdInvitesRepository(db),
    topicsRepository: makePostgresTopicsRepository(db),
    deviceTokensRepository: makePostgresDeviceTokensRepository(db),
    sessionsRepository: makePostgresSessionsRepository(db),
  };
};

describeHouseholdAccessRepository("Postgres", storedWith);

const threeOfUs: Household = {
  ...alexAndSamLinked,
  members: [...alexAndSamLinked.members, { id: robinId, name: "Robin" }],
};
const robin = { provider: "apple", subject: "apple-robin" } as const;
const redeemedAt = new Date("2026-12-24T18:00:00.000Z");
const expiresAt = new Date("2026-12-30T18:00:00.000Z");
const robinsCode = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(1));
const newerCode = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(2));
const inviteForRobin = { householdId: threeOfUs.id, memberId: robinId, expiresAt };
const robinsWait = { id: WaitingJoinId.parse("00000000-0000-4000-8000-000000000001"), joiner: robin, redeemedAt };
const samLeaving = { householdId: threeOfUs.id, memberId: samId, identity: samIdentity, revealedUpTo: undefined };
const alexLeaving = { ...samLeaving, memberId: alexId, identity: alexIdentity };

type Lock = (trx: Transaction<Database>) => Promise<unknown>;
const samsPhone = { memberId: samId, token: DeviceToken.parse("ExponentPushToken[sams-phone]"), registeredAt: redeemedAt };

const lockMembers = (trx: Transaction<Database>) => trx.selectFrom("members").select("id").orderBy("id").forUpdate().execute();
const lockRobin = (trx: Transaction<Database>) =>
  trx.selectFrom("members").select("id").where("id", "=", robinId).forUpdate().execute();
const lockInvites = (trx: Transaction<Database>) =>
  trx.selectFrom("household_invites").select("member_id").orderBy("member_id").forUpdate().execute();

const withRobinInvited = async () => {
  const stored = await storedWith([threeOfUs]);
  const invites = stored.householdInvitesRepository;
  await invites.replace(inviteForRobin, robinsCode);
  return {
    leave: () => stored.householdAccessRepository.leave(samLeaving),
    redeem: () => invites.redeem(robinsCode, robinsWait),
    confirm: () => invites.confirm(threeOfUs.id, robinsWait.id, redeemedAt),
    decline: () => invites.decline(threeOfUs.id, robinsWait.id),
    withdraw: () => invites.withdraw(robin),
    cancel: () => invites.cancel(threeOfUs.id),
    replace: () => invites.replace(inviteForRobin, newerCode),
    deleteHousehold: () => stored.householdsRepository.deleteHousehold(threeOfUs.id),
    findInvite: () => invites.findByHousehold(threeOfUs.id),
    linkedMembers: async () =>
      (await stored.householdsRepository.findById(threeOfUs.id))?.members.flatMap(({ name, identity }) => (identity ? [name] : [])),
  };
};
type Operations = Awaited<ReturnType<typeof withRobinInvited>>;
type InviteOperation = "redeem" | "confirm" | "decline" | "withdraw" | "cancel";

const done = ok(undefined);

it.each<[InviteOperation, Result<void, string>, boolean, readonly Lock[]]>([
  ["redeem", err("join-code-not-valid"), false, [lockRobin, lockInvites]],
  ["confirm", err("no-waiting-join"), true, [lockRobin, lockInvites]],
  ["decline", err("no-waiting-join"), true, [lockInvites]],
  ["withdraw", err("no-waiting-join"), true, [lockInvites]],
  ["cancel", err("no-household-invite"), false, [lockInvites]],
])("ends the invite whether a leave or a %s comes first when both are under way", async (operation, tooLate, robinWaits, locks) => {
  for (const lock of locks) {
    const invited = async (): Promise<Operations> => {
      const operations = await withRobinInvited();
      if (robinWaits) await operations.redeem();
      return operations;
    };

    const leftLast = await invited();
    expect(await queuedBehind(db, lock, [leftLast[operation], leftLast.leave])).toEqual([done, done]);
    expect(await leftLast.findInvite()).toBeUndefined();
    expect(await leftLast.linkedMembers()).toEqual(operation === "confirm" ? ["Alex", "Robin"] : ["Alex"]);

    const leftFirst = await invited();
    expect(await queuedBehind(db, lock, [leftFirst.leave, leftFirst[operation]])).toEqual([done, tooLate]);
    expect(await leftFirst.findInvite()).toBeUndefined();
    expect(await leftFirst.linkedMembers()).toEqual(["Alex"]);
  }
});

it("cancels a new invite stored just before a leave, and lets the one who stays invite again just after", async () => {
  const leftLast = await withRobinInvited();
  expect(await queuedBehind(db, lockRobin, [leftLast.replace, leftLast.leave])).toEqual([done, done]);
  expect(await leftLast.findInvite()).toBeUndefined();

  const leftFirst = await withRobinInvited();
  expect(await queuedBehind(db, lockRobin, [leftFirst.leave, leftFirst.replace])).toEqual([done, done]);
  expect(await leftFirst.findInvite()).toEqual(inviteForRobin);
});

it("answers a leave whether the Household's deletion is under way before or after", async () => {
  const deletedLast = await withRobinInvited();
  expect(await queuedBehind(db, lockMembers, [deletedLast.leave, deletedLast.deleteHousehold])).toEqual([done, undefined]);

  const deletedFirst = await withRobinInvited();
  expect(await queuedBehind(db, lockMembers, [deletedFirst.deleteHousehold, deletedFirst.leave])).toEqual([
    undefined,
    err("not-linked"),
  ]);
});

it("keeps one linked Member when both leaves are under way before either finishes", async () => {
  const { householdAccessRepository } = await storedWith([alexAndSamLinked]);

  expect(
    await queuedBehind(db, lockMembers, [
      () => householdAccessRepository.leave(samLeaving),
      () => householdAccessRepository.leave(alexLeaving),
    ]),
  ).toEqual([done, err("last-linked-member")]);
});

it("never links a leaver elsewhere when a confirm of their wait there is under way too", async () => {
  const samWaitsForJordan = async () => {
    const stored = await storedWith([alexAndSamLinked, jordanAndRiley]);
    const invites = stored.householdInvitesRepository;
    await invites.replace({ householdId: jordanAndRiley.id, memberId: rileyId, expiresAt }, robinsCode);
    await invites.redeem(robinsCode, { ...robinsWait, joiner: samIdentity });
    return {
      leave: () => stored.householdAccessRepository.leave(samLeaving),
      confirm: () => invites.confirm(jordanAndRiley.id, robinsWait.id, redeemedAt),
      whereSamIs: () => stored.householdsRepository.findByIdentity(samIdentity),
    };
  };

  const confirmedFirst = await samWaitsForJordan();
  expect(await queuedBehind(db, lockInvites, [confirmedFirst.confirm, confirmedFirst.leave])).toEqual([
    err("identity-already-linked"),
    done,
  ]);
  expect(await confirmedFirst.whereSamIs()).toBeUndefined();

  const leftFirst = await samWaitsForJordan();
  expect(await queuedBehind(db, lockInvites, [leftFirst.leave, leftFirst.confirm])).toEqual([done, err("no-waiting-join")]);
  expect(await leftFirst.whereSamIs()).toBeUndefined();
});

describe("a write of the leaver's under way as they leave", () => {
  const surprise = {
    id: TopicId.parse("00000000-0000-4000-8000-000000000001"),
    author: samId,
    text: "Surprise",
    privateSince: null,
    position: 0,
    addedAt: redeemedAt,
  };
  const hidden = { ...surprise, privateSince: redeemedAt };
  const lockHousehold = (trx: Transaction<Database>) => trx.selectFrom("households").select("id").forUpdate().execute();
  const lockSam = (trx: Transaction<Database>) => trx.selectFrom("members").select("id").where("id", "=", samId).forUpdate().execute();
  type Stored = Awaited<ReturnType<typeof storedWith>>;

  it.each<[string, Lock, Result<void, string> | string | undefined, (stored: Stored) => Promise<Result<void, string> | string | void>]>([
    [
      "a new Private Topic",
      lockHousehold,
      err("author-not-linked"),
      ({ topicsRepository }) => topicsRepository.add(alexAndSam.id, { topic: hidden, inboxHoldsAtMost: 9 }),
    ],
    [
      "making a Topic private",
      lockSam,
      "missed",
      ({ topicsRepository }) =>
        topicsRepository.update(alexAndSam.id, { member: samId, revealedUpTo: undefined }, { id: surprise.id, privateSince: redeemedAt }),
    ],
    [
      "registering their phone",
      lockHousehold,
      err("member-not-linked"),
      ({ deviceTokensRepository }) => deviceTokensRepository.register(alexAndSamLinked, samsPhone),
    ],
    [
      "saving their email",
      lockSam,
      undefined,
      ({ householdsRepository }) => householdsRepository.updateMembers(alexAndSamLinked, [{ id: samId, email: "new@example.com" }]),
    ],
  ])("leaves nothing of theirs behind: %s", async (operation, lock, tooLate, write) => {
    for (const leaveFirst of [true, false]) {
      const stored = await storedWith([alexAndSamLinked]);
      if (operation === "making a Topic private") {
        await stored.topicsRepository.add(alexAndSam.id, { topic: surprise, inboxHoldsAtMost: 9 });
      }
      const leave = () => stored.householdAccessRepository.leave(samLeaving);
      const late = () => write(stored);

      const outcomes = await queuedBehind(db, lock, leaveFirst ? [leave, late] : [late, leave]);

      expect(outcomes[leaveFirst ? 0 : 1]).toEqual(done);
      if (leaveFirst) expect(outcomes[1]).toEqual(tooLate);
      expect((await stored.householdsRepository.findById(alexAndSam.id))?.members[1]).toEqual({ id: samId, name: "Sam" });
      expect((await stored.topicsRepository.topicsOf(alexAndSam.id)).filter(({ privateSince }) => privateSince)).toEqual([]);
      expect(await stored.deviceTokensRepository.devicesIn(alexAndSam.id)).toEqual([]);
    }
  });
});

it("changes nothing when a leave fails part-way", async () => {
  const stored = await storedWith([alexAndSamLinked]);
  await stored.deviceTokensRepository.register(alexAndSamLinked, samsPhone);
  await db.schema.alterTable("sessions").renameTo("sessions_away").execute();

  await expect(stored.householdAccessRepository.leave(samLeaving)).rejects.toThrow();
  await db.schema.alterTable("sessions_away").renameTo("sessions").execute();

  expect(await stored.householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSamLinked);
  expect(await stored.deviceTokensRepository.devicesOf(samId)).toEqual([samsPhone]);
});
