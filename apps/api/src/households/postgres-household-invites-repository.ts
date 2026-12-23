import { err, HouseholdId, MemberId, ok, type JoinCode, type Result } from "@kin/shared";
import type { Kysely, Transaction } from "kysely";
import { scrypt } from "node:crypto";
import { promisify } from "node:util";
import type { Database } from "../postgres/database";
import type { Identity } from "../sessions/core";
import type { HouseholdInvite, RedeemConflict, ReplaceConflict } from "./household-invites-core";
import { isIdentityTaken } from "./postgres-households-repository";
import type { HouseholdInvitesRepository } from "./ports";

const HASH_BYTES = 32;

// A join code has 50 random bits, few enough to find from a leaked fast hash, so it
// takes scrypt. The salt is the same for every code because redeeming looks a code up by its hash.
const SALT = "kin-household-invite-join-code";
const deriveKey = promisify<string, string, number, Buffer>(scrypt);
const hashJoinCode = async (joinCode: JoinCode) =>
  (await deriveKey(joinCode, SALT, HASH_BYTES)).toString("base64url");

// Deleting a Household and replacing its invite both lock the Member before the invite.
// Redeeming must too: the other order can deadlock with them.
const lockInvitedMember = (trx: Transaction<Database>, codeHash: string) =>
  trx
    .selectFrom("members")
    .select("id")
    .where("id", "in", (members) =>
      members.selectFrom("household_invites").select("member_id").where("code_hash", "=", codeHash),
    )
    .forUpdate()
    .execute();

const spendAndLink = async (
  trx: Transaction<Database>,
  codeHash: string,
  joiner: Identity,
): Promise<Result<void, RedeemConflict>> => {
  await lockInvitedMember(trx, codeHash);
  const spent = await trx
    .deleteFrom("household_invites")
    .where("code_hash", "=", codeHash)
    .returning(["household_id", "member_id"])
    .executeTakeFirst();
  if (!spent) return err("join-code-not-valid");

  const linked = await trx
    .updateTable("members")
    .set({ identity_provider: joiner.provider, identity_subject: joiner.subject })
    .where("household_id", "=", spent.household_id)
    .where("id", "=", spent.member_id)
    .where("identity_provider", "is", null)
    .executeTakeFirst();
  return linked.numUpdatedRows > 0n ? ok(undefined) : err("join-code-not-valid");
};

const storeWhileUnlinked = async (
  trx: Transaction<Database>,
  invite: HouseholdInvite,
  codeHash: string,
): Promise<Result<void, ReplaceConflict>> => {
  const household = await trx
    .selectFrom("households")
    .select("id")
    .where("id", "=", invite.householdId)
    .forKeyShare()
    .executeTakeFirst();
  if (!household) return err("household-gone");

  const unlinked = await trx
    .selectFrom("members")
    .select("id")
    .where("household_id", "=", invite.householdId)
    .where("id", "=", invite.memberId)
    .where("identity_provider", "is", null)
    .forUpdate()
    .executeTakeFirst();
  if (!unlinked) return err("member-already-linked");

  const columns = { member_id: invite.memberId, code_hash: codeHash, expires_at: invite.expiresAt };
  await trx
    .insertInto("household_invites")
    .values({ household_id: invite.householdId, ...columns })
    .onConflict((conflict) => conflict.column("household_id").doUpdateSet(columns))
    .execute();
  return ok(undefined);
};

export const makePostgresHouseholdInvitesRepository = (
  db: Kysely<Database>,
): HouseholdInvitesRepository => ({
  replace: async (invite, joinCode) => {
    const codeHash = await hashJoinCode(joinCode);
    return db.transaction().execute((trx) => storeWhileUnlinked(trx, invite, codeHash));
  },

  findByJoinCode: async (joinCode) => {
    const row = await db
      .selectFrom("household_invites")
      .select(["household_id", "member_id", "expires_at"])
      .where("code_hash", "=", await hashJoinCode(joinCode))
      .executeTakeFirst();
    return row && {
      householdId: HouseholdId.parse(row.household_id),
      memberId: MemberId.parse(row.member_id),
      expiresAt: row.expires_at,
    };
  },

  cancel: async (householdId) => {
    const cancelled = await db
      .deleteFrom("household_invites")
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return cancelled.numDeletedRows > 0n ? ok(undefined) : err("no-household-invite");
  },

  redeem: async (joinCode, joiner) => {
    const codeHash = await hashJoinCode(joinCode);
    try {
      return await db.transaction().execute((trx) => spendAndLink(trx, codeHash, joiner));
    } catch (error) {
      if (isIdentityTaken(error)) return err("identity-already-linked");
      throw error;
    }
  },
});
