import { err, HouseholdId, MemberId, ok, WaitingJoinId, type JoinCode, type Result } from "@lovekeep/shared";
import type { ExpressionBuilder, Kysely, Selectable, Transaction } from "kysely";
import { scrypt } from "node:crypto";
import { promisify } from "node:util";
import type { Database } from "../postgres/database";
import { isUniqueViolation } from "../postgres/errors";
import { identityFromColumns } from "../postgres/identity";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import type { Identity } from "../sessions/core";
import { holdSession } from "../sessions/postgres-sessions-repository";
import { isLinkedToAnotherThan } from "./core";
import {
  isClosedToJoiners,
  type ConfirmConflict,
  type HouseholdInvite,
  type RedeemConflict,
  type ReplaceConflict,
  type StoredHouseholdInvite,
  type WaitingJoin,
} from "./household-invites-core";
import { isIdentityTaken, makePostgresHouseholdsRepository } from "./postgres-households-repository";
import type { HouseholdInvitesRepository } from "./ports";

const HASH_BYTES = 32;

// A join code has 50 random bits, few enough to find from a leaked fast hash, so it
// takes scrypt. The salt is the same for every code because redeeming looks a code up by its hash.
const SALT = "lovekeep-household-invite-join-code";
const deriveKey = promisify<string, string, number, Buffer>(scrypt);
const hashJoinCode = async (joinCode: JoinCode) =>
  (await deriveKey(joinCode, SALT, HASH_BYTES)).toString("base64url");

const NOBODY_WAITING = {
  waiting_join_id: null,
  joiner_provider: null,
  joiner_subject: null,
  redeemed_at: null,
} as const;

const isAwaitedBy =
  ({ provider, subject }: Identity) =>
  (invite: ExpressionBuilder<Database, "household_invites">) =>
    invite.and({ joiner_provider: provider, joiner_subject: subject });

const isJoinerWaitingElsewhere = (error: unknown) => isUniqueViolation(error, "household_invites_joiner_key");

const toWaitingJoin = (row: Selectable<Database["household_invites"]>): WaitingJoin | undefined => {
  const { waiting_join_id, joiner_provider, joiner_subject, redeemed_at } = row;
  if (waiting_join_id === null || joiner_provider === null || joiner_subject === null || redeemed_at === null) {
    return undefined;
  }
  return {
    id: WaitingJoinId.parse(waiting_join_id),
    joiner: identityFromColumns(joiner_provider, joiner_subject),
    redeemedAt: redeemed_at,
  };
};

const toStoredInvite = (row: Selectable<Database["household_invites"]>): StoredHouseholdInvite => {
  const waitingJoin = toWaitingJoin(row);
  return {
    householdId: HouseholdId.parse(row.household_id),
    memberId: MemberId.parse(row.member_id),
    expiresAt: row.expires_at,
    ...(waitingJoin && { waitingJoin }),
  };
};

// Deleting a Household and replacing its invite both lock the Member before the invite.
// Redeeming and confirming must too: the other order can deadlock with them.
const lockUnlinkedInvitedMember = (
  trx: Transaction<Database>,
  inviteColumn: "code_hash" | "waiting_join_id",
  value: string,
  now: Date,
) =>
  trx
    .selectFrom("members")
    .select("id")
    .where("id", "in", (members) =>
      members
        .selectFrom("household_invites")
        .select("member_id")
        .where(inviteColumn, "=", value)
        .where("expires_at", ">", now),
    )
    .where("identity_provider", "is", null)
    .forUpdate()
    .executeTakeFirst();

// Two people leaving can each wait to join the other's Household, so both take the invites in one order.
export const lockInvitesEndedByLeaving = (trx: Transaction<Database>, householdId: HouseholdId, leaver: Identity) =>
  trx
    .selectFrom("household_invites")
    .select("household_id")
    .where((invite) => invite.or([invite("household_id", "=", householdId), isAwaitedBy(leaver)(invite)]))
    .orderBy("household_id")
    .forUpdate()
    .execute();

const recordWaitingJoin = async (
  trx: Transaction<Database>,
  codeHash: string,
  { id, joiner, redeemedAt }: WaitingJoin,
): Promise<Result<void, RedeemConflict>> => {
  if (!(await lockUnlinkedInvitedMember(trx, "code_hash", codeHash, redeemedAt))) return err("join-code-not-valid");

  await trx
    .updateTable("household_invites")
    .set(NOBODY_WAITING)
    .where(isAwaitedBy(joiner))
    .where("expires_at", "<=", redeemedAt)
    .execute();

  const recorded = await trx
    .updateTable("household_invites")
    .set({
      waiting_join_id: id,
      joiner_provider: joiner.provider,
      joiner_subject: joiner.subject,
      redeemed_at: redeemedAt,
    })
    .where("code_hash", "=", codeHash)
    .where("waiting_join_id", "is", null)
    .executeTakeFirst();
  if (recorded.numUpdatedRows > 0n) return ok(undefined);

  const alreadyTheirs = await trx
    .selectFrom("household_invites")
    .select("household_id")
    .where("code_hash", "=", codeHash)
    .where(isAwaitedBy(joiner))
    .executeTakeFirst();
  return alreadyTheirs ? ok(undefined) : err("join-code-not-valid");
};

const spendAndLink = async (
  trx: Transaction<Database>,
  householdId: HouseholdId,
  waitingJoinId: WaitingJoinId,
  confirmedAt: Date,
): Promise<Result<void, ConfirmConflict>> => {
  if (!(await lockUnlinkedInvitedMember(trx, "waiting_join_id", waitingJoinId, confirmedAt))) return err("no-waiting-join");

  const spent = await trx
    .deleteFrom("household_invites")
    .where("household_id", "=", householdId)
    .where("waiting_join_id", "=", waitingJoinId)
    .returning(["member_id", "joiner_provider", "joiner_subject"])
    .executeTakeFirst();
  if (!spent) return err("no-waiting-join");

  await trx
    .updateTable("members")
    .set({ identity_provider: spent.joiner_provider, identity_subject: spent.joiner_subject })
    .where("household_id", "=", householdId)
    .where("id", "=", spent.member_id)
    .execute();
  return ok(undefined);
};

const storeWhileUnlinked = async (
  trx: Transaction<Database>,
  invite: HouseholdInvite,
  codeHash: string,
  madeAt: Date,
): Promise<Result<void, ReplaceConflict>> => {
  // KEY SHARE wouldn't wait for a deletion closing the Household to joiners.
  const household = await trx
    .selectFrom("households")
    .select("closed_to_joiners_until")
    .where("id", "=", invite.householdId)
    .forShare()
    .executeTakeFirst();
  if (!household) return err("household-gone");
  if (isClosedToJoiners(household.closed_to_joiners_until, madeAt)) return err("household-being-deleted");

  const unlinked = await trx
    .selectFrom("members")
    .select("id")
    .where("household_id", "=", invite.householdId)
    .where("id", "=", invite.memberId)
    .where("identity_provider", "is", null)
    .forUpdate()
    .executeTakeFirst();
  if (!unlinked) return err("member-already-linked");

  const columns = {
    member_id: invite.memberId,
    code_hash: codeHash,
    expires_at: invite.expiresAt,
    ...NOBODY_WAITING,
  };
  await trx
    .insertInto("household_invites")
    .values({ household_id: invite.householdId, ...columns })
    .onConflict((conflict) => conflict.column("household_id").doUpdateSet(columns))
    .execute();
  return ok(undefined);
};

const closeToJoiners = async (
  trx: Transaction<Database>,
  householdId: HouseholdId,
  staying: Identity,
  until: Date,
): Promise<Result<void, "other-member-linked">> => {
  await lockHouseholdWithoutBlockingForeignKeyChecks(trx, householdId);
  // A confirm under way holds the invite, so cancelling waits for it and the Members read next show whom it linked.
  await makePostgresHouseholdInvitesRepository(trx).cancel(householdId);
  const household = await makePostgresHouseholdsRepository(trx).findById(householdId);
  if (isLinkedToAnotherThan(household?.members ?? [], staying)) return err("other-member-linked");
  await trx.updateTable("households").set({ closed_to_joiners_until: until }).where("id", "=", householdId).execute();
  return ok(undefined);
};

export const makePostgresHouseholdInvitesRepository = (
  db: Kysely<Database>,
): HouseholdInvitesRepository => ({
  replace: async (invite, joinCode, madeAt) => {
    const codeHash = await hashJoinCode(joinCode);
    return db.transaction().execute((trx) => storeWhileUnlinked(trx, invite, codeHash, madeAt));
  },

  closeToJoiners: (householdId, staying, until) =>
    db.transaction().execute((trx) => closeToJoiners(trx, householdId, staying, until)),

  findByJoinCode: async (joinCode) => {
    const codeHash = await hashJoinCode(joinCode);
    const row = await db
      .selectFrom("household_invites")
      .selectAll()
      .where("code_hash", "=", codeHash)
      .executeTakeFirst();
    return row && toStoredInvite(row);
  },

  findByHousehold: async (householdId) => {
    const row = await db
      .selectFrom("household_invites")
      .selectAll()
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return row && toStoredInvite(row);
  },

  findByJoiner: async (joiner) => {
    const row = await db
      .selectFrom("household_invites")
      .selectAll()
      .where(isAwaitedBy(joiner))
      .executeTakeFirst();
    return row && toStoredInvite(row);
  },

  cancel: async (householdId) => {
    const cancelled = await db
      .deleteFrom("household_invites")
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return cancelled.numDeletedRows > 0n ? ok(undefined) : err("no-household-invite");
  },

  redeem: async (joinCode, waitingJoin, sessionToken) => {
    const codeHash = await hashJoinCode(joinCode);
    try {
      return await db.transaction().execute(async (trx) =>
        (await holdSession(trx, sessionToken, waitingJoin.joiner))
          ? recordWaitingJoin(trx, codeHash, waitingJoin)
          : err("not-signed-in"),
      );
    } catch (error) {
      if (isJoinerWaitingElsewhere(error)) return err("already-waiting-to-join");
      throw error;
    }
  },

  confirm: async (householdId, waitingJoinId, confirmedAt) => {
    try {
      return await db.transaction().execute((trx) => spendAndLink(trx, householdId, waitingJoinId, confirmedAt));
    } catch (error) {
      if (!isIdentityTaken(error)) throw error;
      await db
        .updateTable("household_invites")
        .set(NOBODY_WAITING)
        .where("household_id", "=", householdId)
        .where("waiting_join_id", "=", waitingJoinId)
        .execute();
      return err("identity-already-linked");
    }
  },

  decline: async (householdId, waitingJoinId) => {
    const declined = await db
      .deleteFrom("household_invites")
      .where("household_id", "=", householdId)
      .where("waiting_join_id", "=", waitingJoinId)
      .executeTakeFirst();
    return declined.numDeletedRows > 0n ? ok(undefined) : err("no-waiting-join");
  },

  withdraw: async (joiner) => {
    const withdrawn = await db
      .updateTable("household_invites")
      .set(NOBODY_WAITING)
      .where(isAwaitedBy(joiner))
      .executeTakeFirst();
    return withdrawn.numUpdatedRows > 0n ? ok(undefined) : err("no-waiting-join");
  },
});
