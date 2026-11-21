import type { Kysely } from "kysely";
import type { Household } from "../households/core";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import type { Database } from "../postgres/database";

export const storeHouseholds = async (db: Kysely<Database>, households: readonly Household[]) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  return householdsRepository;
};
