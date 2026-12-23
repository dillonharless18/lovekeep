import type { HouseholdId } from "@kin/shared";
import type { Transaction } from "kysely";
import type { Database } from "./database";

export const serialiseAddsWithoutBlockingForeignKeyChecks = (trx: Transaction<Database>, householdId: HouseholdId) =>
  trx.selectFrom("households").select("id").where("id", "=", householdId).forNoKeyUpdate().execute();
