import type { Kysely, Transaction } from "kysely";
import type { Result } from "@lovekeep/shared";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import type { Database } from "../postgres/database";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { checkMayLeave, type LeaveConflict, type Leaving } from "./leaving-core";
import type { HouseholdAccessRepository } from "./ports";
import { lockInvitesEndedByLeaving, makePostgresHouseholdInvitesRepository } from "./postgres-household-invites-repository";
import { toMember } from "./postgres-households-repository";

const leave = async (trx: Transaction<Database>, leaving: Leaving): Promise<Result<void, LeaveConflict>> => {
  const { householdId, memberId, identity, revealedUpTo } = leaving;
  // Every leave and every deletion of a Household takes this lock first, so the last two linked Members can't both leave.
  await lockHouseholdWithoutBlockingForeignKeyChecks(trx, householdId);
  const members = trx.selectFrom("members").selectAll().where("household_id", "=", householdId).orderBy("id");
  const mayLeave = checkMayLeave((await members.execute()).map(toMember), leaving);
  if (!mayLeave.ok) return mayLeave;

  // The order avoids deadlocks. Recording a push receipt locks the Device before the Member; redeeming and
  // confirming lock the Member before the invite; and a confirm of this person's wait elsewhere waits for the
  // unlinking below while it holds that invite.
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
  await makePostgresSessionsRepository(trx).endSessionsOf(identity);
  return mayLeave;
};

export const makePostgresHouseholdAccessRepository = (db: Kysely<Database>): HouseholdAccessRepository => ({
  leave: (leaving) => db.transaction().execute((trx) => leave(trx, leaving)),
});
