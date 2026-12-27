import type { HouseholdId } from "@lovekeep/shared";
import type { Transaction } from "kysely";
import type { Database } from "./database";

// NO KEY UPDATE serialises racing adds without blocking the FK checks' KEY SHARE locks.
export const serialiseAddsWithoutBlockingForeignKeyChecks = (trx: Transaction<Database>, householdId: HouseholdId) =>
  trx.selectFrom("households").select("id").where("id", "=", householdId).forNoKeyUpdate().execute();
