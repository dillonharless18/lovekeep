import type { HouseholdId } from "@lovekeep/shared";
import type { Transaction } from "kysely";
import type { Database } from "./database";

// NO KEY UPDATE makes racing adds and leaves take turns without blocking the FK checks' KEY SHARE locks.
export const lockHouseholdWithoutBlockingForeignKeyChecks = (trx: Transaction<Database>, householdId: HouseholdId) =>
  trx.selectFrom("households").select("id").where("id", "=", householdId).forNoKeyUpdate().execute();
