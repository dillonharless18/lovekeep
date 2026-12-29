import type { Kysely, Transaction } from "kysely";
import { err, ok, type HouseholdId, type Result } from "@lovekeep/shared";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import type { Database } from "../postgres/database";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import type { Identity } from "../sessions/core";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { isLinkedToAnotherThan } from "./core";
import { checkMayLeave, type LeaveConflict, type Leaving } from "./leaving-core";
import type { HouseholdAccessRepository } from "./ports";
import { lockInvitesEndedByLeaving, makePostgresHouseholdInvitesRepository } from "./postgres-household-invites-repository";
import { makePostgresHouseholdsRepository, toMember } from "./postgres-households-repository";

const leave = async (trx: Transaction<Database>, leaving: Leaving): Promise<Result<void, LeaveConflict>> => {
  const { householdId, memberId, identity, revealedUpTo } = leaving;
  // Every leave and every deletion of a Household takes this lock first, so the last two linked Members can't both leave.
  await lockHouseholdWithoutBlockingForeignKeyChecks(trx, householdId);
  const members = trx.selectFrom("members").selectAll().where("household_id", "=", householdId).orderBy("id");
  const mayLeave = checkMayLeave((await members.execute()).map(toMember), leaving);
  if (!mayLeave.ok) return mayLeave;

  // The order avoids deadlocks. Redeeming holds the joiner's Session before the Member and the invite. Recording a push receipt locks the Device before the Member; redeeming and
  // confirming lock the Member before the invite; and a confirm of this person's wait elsewhere waits for the
  // unlinking below while it holds that invite.
  await makePostgresSessionsRepository(trx).endSessionsOf(identity);
  await makePostgresDeviceTokensRepository(trx).unregisterAll(memberId);
  await members.forUpdate().execute();
  await lockInvitesEndedByLeaving(trx, householdId, identity);
  const invites = makePostgresHouseholdInvitesRepository(trx);
  await invites.cancel(householdId);
  await invites.withdraw(identity);
  await makePostgresTopicsRepository(trx).removeUnrevealedOf(householdId, { member: memberId, identity, revealedUpTo });
  await trx
    .updateTable("members")
    .set({ identity_provider: null, identity_subject: null, email: null })
    .where("id", "=", memberId)
    .execute();
  return mayLeave;
};

const closeToJoiners = async (
  trx: Transaction<Database>,
  householdId: HouseholdId,
  staying: Identity,
): Promise<Result<void, "other-member-linked">> => {
  // A confirm under way holds the invite, so cancelling waits for it and the Members read next show whom it linked.
  await makePostgresHouseholdInvitesRepository(trx).cancel(householdId);
  const household = await makePostgresHouseholdsRepository(trx).findById(householdId);
  return isLinkedToAnotherThan(household?.members ?? [], staying) ? err("other-member-linked") : ok(undefined);
};

class LinkedMeanwhile extends Error {}

const endAccess = async (trx: Transaction<Database>, identity: Identity) => {
  // Sessions end first: a redeem under way holds one, so its wait is there to withdraw, and a later one finds none.
  await makePostgresSessionsRepository(trx).endSessionsOf(identity);
  await makePostgresHouseholdInvitesRepository(trx).withdraw(identity);
  if (await makePostgresHouseholdsRepository(trx).findByIdentity(identity)) throw new LinkedMeanwhile();
};

export const makePostgresHouseholdAccessRepository = (db: Kysely<Database>): HouseholdAccessRepository => ({
  leave: (leaving) => db.transaction().execute((trx) => leave(trx, leaving)),
  closeToJoiners: (householdId, staying) => db.transaction().execute((trx) => closeToJoiners(trx, householdId, staying)),
  endAccess: async (identity) => {
    try {
      await db.transaction().execute((trx) => endAccess(trx, identity));
      return ok(undefined);
    } catch (error) {
      if (error instanceof LinkedMeanwhile) return err("linked-meanwhile");
      throw error;
    }
  },
});
