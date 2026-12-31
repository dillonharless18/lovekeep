import { DeviceToken, err, JOIN_CODE_LENGTH, joinCodeFrom, MemberId, ok, TopicId, WaitingJoinId, type Result } from "@lovekeep/shared";
import type { Kysely, Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { AwaitedReceipt } from "../devices/core";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import type { Database } from "../postgres/database";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import {
  alexAndSam,
  alexAndSamLinked,
  alexId,
  alexIdentity,
  jordanAndRiley,
  jordanId,
  jordanIdentity,
  rileyId,
  robinId,
  samId,
  samIdentity,
} from "../testing/households";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { storeHouseholds } from "../testing/postgres-households";
import { queuedBehind, waitsForLocks, type Outcome } from "../testing/postgres-locks";
import { redeemingWhileSignedIn, sessionTokenOf } from "../testing/redeeming";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import type { Household } from "./core";
import { describeHouseholdAccessRepository } from "./household-access-repository.shared-suite";
import { makePostgresHouseholdAccessRepository } from "./postgres-household-access-repository";
import { makePostgresHouseholdInvitesRepository } from "./postgres-household-invites-repository";
import { makeHouseholds } from "./shell";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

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
const closedUntil = new Date("2026-12-24T18:15:00.000Z");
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

const lockSessions = (trx: Transaction<Database>) => trx.selectFrom("sessions").select("token_hash").forUpdate().execute();

const withRobinInvited = async () => {
  const stored = await storedWith([threeOfUs]);
  const invites = redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository);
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

const whileAway = async (table: "household_invites" | "topics", step: () => Promise<void>) => {
  await db.schema.alterTable(table).renameTo(`${table}_away`).execute();
  try {
    await step();
  } finally {
    await db.schema.alterTable(`${table}_away`).renameTo(table).execute();
  }
};

it.each<[InviteOperation, string, Lock, Result<void, string>, boolean]>([
  ["redeem", "Robin", lockRobin, err("join-code-not-valid"), false],
  ["redeem", "the invite", lockInvites, err("join-code-not-valid"), false],
  ["confirm", "Robin", lockRobin, err("no-waiting-join"), true],
  ["confirm", "the invite", lockInvites, err("no-waiting-join"), true],
  ["decline", "the invite", lockInvites, err("no-waiting-join"), true],
  ["withdraw", "the invite", lockInvites, err("no-waiting-join"), true],
  ["cancel", "the invite", lockInvites, err("no-household-invite"), false],
])("ends the invite whether a leave or a %s comes first when both wait for %s", waitsForLocks(4), async (operation, _, lock, tooLate, robinWaits) => {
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
});

it("cancels a new invite stored just before a leave, and lets the one who stays invite again just after", waitsForLocks(4), async () => {
  const leftLast = await withRobinInvited();
  expect(await queuedBehind(db, lockRobin, [leftLast.replace, leftLast.leave])).toEqual([done, done]);
  expect(await leftLast.findInvite()).toBeUndefined();

  const leftFirst = await withRobinInvited();
  expect(await queuedBehind(db, lockRobin, [leftFirst.leave, leftFirst.replace])).toEqual([done, done]);
  expect(await leftFirst.findInvite()).toEqual(inviteForRobin);
});

it("answers a leave whether the Household's deletion is under way before or after", waitsForLocks(4), async () => {
  const deletedLast = await withRobinInvited();
  expect(await queuedBehind(db, lockMembers, [deletedLast.leave, deletedLast.deleteHousehold])).toEqual([done, undefined]);

  const deletedFirst = await withRobinInvited();
  expect(await queuedBehind(db, lockMembers, [deletedFirst.deleteHousehold, deletedFirst.leave])).toEqual([
    undefined,
    err("not-linked"),
  ]);
});

it("keeps one linked Member when both leaves are under way before either finishes", waitsForLocks(2), async () => {
  const { householdAccessRepository } = await storedWith([alexAndSamLinked]);

  expect(
    await queuedBehind(db, lockMembers, [
      () => householdAccessRepository.leave(samLeaving),
      () => householdAccessRepository.leave(alexLeaving),
    ]),
  ).toEqual([done, err("last-linked-member")]);
});

it("never links a leaver elsewhere when a confirm of their wait there is under way too", waitsForLocks(4), async () => {
  const samWaitsForJordan = async () => {
    const stored = await storedWith([alexAndSamLinked, jordanAndRiley]);
    const invites = redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository);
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

it("takes the leaver's Private Topics in id order, whichever was stored first", waitsForLocks(1), async () => {
  const stored = await storedWith([alexAndSamLinked]);
  const [lower, higher] = [1, 2].map((n) => TopicId.parse(`00000000-0000-4000-8000-00000000000${n}`)) as [TopicId, TopicId];
  for (const id of [higher, lower]) {
    const topic = { id, author: samId, text: "Surprise", privateSince: redeemedAt, position: 0, addedAt: redeemedAt };
    await stored.topicsRepository.add(alexAndSam.id, { topic, addedBy: samIdentity, inboxHoldsAtMost: 9 });
  }
  const lockLower = (trx: Transaction<Database>) => trx.selectFrom("topics").select("id").where("id", "=", lower).forUpdate().execute();
  const notYetTaken = () => db.selectFrom("topics").select("id").forUpdate().skipLocked().execute();

  let free: unknown;
  const left = await queuedBehind(db, lockLower, [() => stored.householdAccessRepository.leave(samLeaving)], async () => {
    free = await notYetTaken();
  });

  expect(free).toEqual([{ id: higher }]);
  expect(left).toEqual([done]);
  expect(await stored.topicsRepository.topicsOf(alexAndSam.id)).toEqual([]);
});

it.each([
  ["a leave", ({ householdAccessRepository }) => householdAccessRepository.leave(samLeaving), done],
  ["recording push receipts", ({ deviceTokensRepository }, sentTo) => deviceTokensRepository.awaitReceipts(sentTo), undefined],
] satisfies readonly [string, (stored: Awaited<ReturnType<typeof storedWith>>, sentTo: readonly AwaitedReceipt[]) => Outcome, unknown][])(
  "takes a Member's Devices in token order for %s, whichever comes first",
  waitsForLocks(1),
  async (_, operation, outcome) => {
    const stored = await storedWith([alexAndSamLinked]);
    const lower = samsPhone;
    const higher = { ...samsPhone, token: DeviceToken.parse("ExponentPushToken[sams-tablet]") };
    for (const device of [higher, lower]) await stored.deviceTokensRepository.register(alexAndSamLinked, device);
    const sentTo = [higher, lower].map((device) => ({ ...device, receiptId: `to-${device.token}`, sentAt: redeemedAt }));
    const lockLower = (trx: Transaction<Database>) =>
      trx.selectFrom("device_tokens").select("token").where("token", "=", lower.token).forUpdate().execute();

    let free: unknown;
    const finished = await queuedBehind(db, lockLower, [() => operation(stored, sentTo)], async () => {
      free = await db.selectFrom("device_tokens").select("token").forUpdate().skipLocked().execute();
    });

    expect(free).toEqual([{ token: higher.token }]);
    expect(finished).toEqual([outcome]);
  },
);

it("takes the invites a leave ends in Household order, the leaver's own Household's included", waitsForLocks(1), async () => {
  const casey = { id: MemberId.parse("ad6c7b8a-9d0e-4f1a-8b2c-4d5e6f7a8b9c"), name: "Casey", identity: { provider: "apple", subject: "apple-casey" } } as const;
  const [jordan, riley] = jordanAndRiley.members;
  const jordansHousehold: Household = { ...jordanAndRiley, members: [jordan, casey, riley] };
  const stored = await storedWith([threeOfUs, jordansHousehold]);
  const invites = redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository);
  await invites.replace({ householdId: jordansHousehold.id, memberId: rileyId, expiresAt }, newerCode);
  await invites.replace(inviteForRobin, robinsCode);
  await invites.redeem(robinsCode, { ...robinsWait, joiner: jordanIdentity });
  const lockRobinsInvite = (trx: Transaction<Database>) =>
    trx.selectFrom("household_invites").select("household_id").where("household_id", "=", threeOfUs.id).forUpdate().execute();
  const notYetTaken = () => db.selectFrom("household_invites").select("household_id").forUpdate().skipLocked().execute();
  const jordanLeaving = { householdId: jordansHousehold.id, memberId: jordanId, identity: jordanIdentity, revealedUpTo: undefined };

  let free: unknown;
  const left = await queuedBehind(db, lockRobinsInvite, [() => stored.householdAccessRepository.leave(jordanLeaving)], async () => {
    free = await notYetTaken();
  });

  expect(free).toEqual([{ household_id: jordansHousehold.id }]);
  expect(left).toEqual([done]);
  expect(await invites.findByHousehold(jordansHousehold.id)).toBeUndefined();
  expect(await invites.findByHousehold(threeOfUs.id)).toEqual(inviteForRobin);
});

it("leaves no wait elsewhere when a leaver's redeem is under way too", waitsForLocks(4), async () => {
  for (const leaveFirst of [true, false]) {
    const stored = await storedWith([alexAndSamLinked, jordanAndRiley]);
    const invites = redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository);
    await invites.replace({ householdId: jordanAndRiley.id, memberId: rileyId, expiresAt }, robinsCode);
    await stored.sessionsRepository.save(sessionTokenOf(samIdentity), samIdentity);
    const leave = () => stored.householdAccessRepository.leave(samLeaving);
    const redeem = () => invites.redeem(robinsCode, { ...robinsWait, joiner: samIdentity });

    const outcomes = await queuedBehind(db, lockSessions, leaveFirst ? [leave, redeem] : [redeem, leave]);

    expect(outcomes).toEqual([done, leaveFirst ? err("not-signed-in") : done]);
    expect(await invites.findByJoiner(samIdentity)).toBeUndefined();
  }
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

  const nothingStored = async () => undefined;
  const sharedTopicStored = ({ topicsRepository }: Stored) =>
    topicsRepository.add(alexAndSam.id, { topic: surprise, addedBy: samIdentity, inboxHoldsAtMost: 9 });

  it.each<[string, (stored: Stored) => Promise<unknown>, Lock, Result<void, string> | string | undefined, (stored: Stored) => Promise<Result<void, string> | string | void>]>([
    [
      "a new Private Topic",
      nothingStored,
      lockHousehold,
      err("member-link-changed"),
      ({ topicsRepository }) => topicsRepository.add(alexAndSam.id, { topic: hidden, addedBy: samIdentity, inboxHoldsAtMost: 9 }),
    ],
    [
      "making a Topic private",
      sharedTopicStored,
      lockSam,
      "missed",
      ({ topicsRepository }) =>
        topicsRepository.update(alexAndSam.id, { member: samId, identity: samIdentity, revealedUpTo: undefined }, { id: surprise.id, privateSince: redeemedAt }),
    ],
    [
      "registering their phone",
      nothingStored,
      lockHousehold,
      err("member-link-changed"),
      ({ deviceTokensRepository }) => deviceTokensRepository.register(alexAndSamLinked, samsPhone),
    ],
    [
      "saving their email",
      nothingStored,
      lockSam,
      undefined,
      ({ householdsRepository }) => householdsRepository.updateMembers(alexAndSamLinked, [{ id: samId, email: "new@example.com" }]),
    ],
    [
      "setting their Love languages",
      nothingStored,
      lockSam,
      err("household-changed"),
      ({ householdsRepository }) => householdsRepository.setLoveLanguages(alexAndSamLinked, samIdentity, samId, ["quality-time"]),
    ],
  ])("leaves nothing of theirs behind: %s", waitsForLocks(4), async (_operation, setUp, lock, tooLate, write) => {
    for (const leaveFirst of [true, false]) {
      const stored = await storedWith([alexAndSamLinked]);
      await setUp(stored);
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

it("refuses the leaver's Love languages for an unlinked Member once their leave is under way", waitsForLocks(2), async () => {
  const { householdAccessRepository, householdsRepository } = await storedWith([threeOfUs]);
  const leave = () => householdAccessRepository.leave(samLeaving);
  const setRobins = () => householdsRepository.setLoveLanguages(threeOfUs, samIdentity, robinId, ["quality-time"]);

  expect(await queuedBehind(db, lockRobin, [leave, setRobins])).toEqual([done, err("household-changed")]);

  expect((await householdsRepository.findById(threeOfUs.id))?.members[2]).toEqual({ id: robinId, name: "Robin" });
});

describe("someone waiting to join who deletes their account", () => {
  const robinWaiting = async () => {
    const operations = await withRobinInvited();
    await operations.redeem();
    return {
      ...operations,
      endAccess: () => makePostgresHouseholdAccessRepository(db).endAccess(robin),
      stillSignedIn: async () => {
        const holder = await makePostgresSessionsRepository(db).findIdentity(sessionTokenOf(robin));
        return holder !== undefined;
      },
    };
  };
  it("is told they're linked, and stays signed in, when the confirm comes first, and can't be confirmed when it comes second", waitsForLocks(4), async () => {
    const confirmedFirst = await robinWaiting();
    expect(await queuedBehind(db, lockInvites, [confirmedFirst.confirm, confirmedFirst.endAccess])).toEqual([
      done,
      err("linked-meanwhile"),
    ]);
    expect(await confirmedFirst.stillSignedIn()).toBe(true);

    const endedFirst = await robinWaiting();
    expect(await queuedBehind(db, lockInvites, [endedFirst.endAccess, endedFirst.confirm])).toEqual([done, err("no-waiting-join")]);
    expect(await endedFirst.stillSignedIn()).toBe(false);
    expect(await endedFirst.linkedMembers()).toEqual(["Alex", "Sam"]);
  });

  it("leaves no wait whether their redeem or their deletion comes first", waitsForLocks(4), async () => {
    const redeemedFirst = await robinWaiting();
    await redeemedFirst.withdraw();
    expect(await queuedBehind(db, lockRobin, [redeemedFirst.redeem, redeemedFirst.endAccess])).toEqual([done, done]);
    expect(await redeemedFirst.findInvite()).toEqual(inviteForRobin);

    const endedFirst = await robinWaiting();
    await endedFirst.withdraw();
    expect(await queuedBehind(db, lockSessions, [endedFirst.endAccess, endedFirst.redeem])).toEqual([done, err("not-signed-in")]);
    expect(await endedFirst.findInvite()).toEqual(inviteForRobin);
  });

  it("keeps their Sessions when their wait can't be withdrawn, so they can delete again", async () => {
    const waiting = await robinWaiting();

    await whileAway("household_invites", () => expect(waiting.endAccess()).rejects.toThrow());

    expect(await waiting.stillSignedIn()).toBe(true);
    expect(await waiting.endAccess()).toEqual(done);
    expect(await waiting.findInvite()).toEqual(inviteForRobin);
  });
});

it("tells a Household about to be deleted of anyone a confirm under way links, and refuses a confirm that comes second", waitsForLocks(4), async () => {
  const samWaitsForAlex = async () => {
    const stored = await storedWith([alexAndSam]);
    const invites = redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository);
    await invites.replace({ ...inviteForRobin, memberId: samId }, robinsCode);
    await invites.redeem(robinsCode, { ...robinsWait, joiner: samIdentity });
    return {
      confirm: () => invites.confirm(alexAndSam.id, robinsWait.id, redeemedAt),
      close: () => invites.closeToJoiners(alexAndSam.id, alexIdentity, closedUntil),
    };
  };

  const confirmedFirst = await samWaitsForAlex();
  expect(await queuedBehind(db, lockInvites, [confirmedFirst.confirm, confirmedFirst.close])).toEqual([
    done,
    err("other-member-linked"),
  ]);

  const closedFirst = await samWaitsForAlex();
  expect(await queuedBehind(db, lockInvites, [closedFirst.close, closedFirst.confirm])).toEqual([done, err("no-waiting-join")]);
});

it("keeps no invite made as a Household closes to joiners, whichever comes first", waitsForLocks(4), async () => {
  const lockHousehold = (trx: Transaction<Database>) => lockHouseholdWithoutBlockingForeignKeyChecks(trx, alexAndSam.id);
  const closingToJoiners = async () => {
    const { householdInvitesRepository: invites } = await storedWith([alexAndSam]);
    return {
      invites,
      close: () => invites.closeToJoiners(alexAndSam.id, alexIdentity, closedUntil),
      invite: () => invites.replace({ ...inviteForRobin, memberId: samId }, robinsCode, redeemedAt),
    };
  };

  const closedFirst = await closingToJoiners();
  expect(await queuedBehind(db, lockHousehold, [closedFirst.close, closedFirst.invite])).toEqual([
    done,
    err("household-being-deleted"),
  ]);
  expect(await closedFirst.invites.findByHousehold(alexAndSam.id)).toBeUndefined();

  const invitedFirst = await closingToJoiners();
  expect(await queuedBehind(db, lockHousehold, [invitedFirst.invite, invitedFirst.close])).toEqual([done, done]);
  expect(await invitedFirst.invites.findByHousehold(alexAndSam.id)).toBeUndefined();
});

it("lets nobody join from another phone's new invite while a module's data is being deleted", waitsForLocks(1), async () => {
  const stored = await storedWith([alexAndSam]);
  const { householdInvitesRepository, householdsRepository, sessionsRepository, topicsRepository } = stored;
  const invites = redeemingWhileSignedIn(householdInvitesRepository, sessionsRepository);
  const topic = {
    id: TopicId.parse("00000000-0000-4000-8000-000000000003"),
    author: alexId,
    text: "Daycare costs",
    privateSince: null,
    position: 0,
    addedAt: redeemedAt,
  };
  await topicsRepository.add(alexAndSam.id, { topic, addedBy: alexIdentity, inboxHoldsAtMost: 9 });
  const households = makeHouseholds({
    ...stored,
    meetingsRepository: makePostgresMeetingsRepository(db),
    idGenerator: makeCryptoIdGenerator(),
    clock: makeFakeClock(redeemedAt),
    dataOwners: [
      {
        module: "topics",
        deleteHouseholdData: async ({ id }) => {
          await db.deleteFrom("topics").where("household_id", "=", id).execute();
        },
      },
    ],
    timeZoneFollowers: [],
  });
  const lockTopics = (trx: Transaction<Database>) => trx.selectFrom("topics").select("id").forUpdate().execute();
  const samTriesToJoin = async () => {
    await invites.replace({ ...inviteForRobin, memberId: samId }, robinsCode, redeemedAt);
    await invites.redeem(robinsCode, { ...robinsWait, joiner: samIdentity });
    expect(await invites.confirm(alexAndSam.id, robinsWait.id, redeemedAt)).toEqual(err("no-waiting-join"));
  };

  expect(await queuedBehind(db, lockTopics, [() => households.deleteHouseholdFor(alexIdentity)], samTriesToJoin)).toEqual([done]);

  expect(await householdsRepository.findById(alexAndSam.id)).toBeUndefined();
});

it("changes nothing when a leave fails part-way", async () => {
  const stored = await storedWith([alexAndSamLinked]);
  await stored.deviceTokensRepository.register(alexAndSamLinked, samsPhone);
  await stored.sessionsRepository.save("sams-phone", samIdentity);

  await whileAway("topics", () => expect(stored.householdAccessRepository.leave(samLeaving)).rejects.toThrow());

  expect(await stored.householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSamLinked);
  expect(await stored.deviceTokensRepository.devicesOf(samId)).toEqual([samsPhone]);
  expect(await stored.sessionsRepository.findIdentity("sams-phone")).toEqual(samIdentity);
});
