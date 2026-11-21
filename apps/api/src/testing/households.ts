import { HouseholdId, MemberId } from "@kin/shared";
import type { Kysely } from "kysely";
import type { Household } from "../households/core";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import type { Database } from "../postgres/database";

export const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
export const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
export const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");

export const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: { provider: "apple", subject: "apple-alex" } },
    { id: samId, name: "Sam" },
  ],
};

export const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: jordanId, name: "Jordan", identity: { provider: "apple", subject: "apple-jordan" } },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

export const storeHouseholds = async (db: Kysely<Database>, households: readonly Household[]) => {
  await db.deleteFrom("households").execute();
  const householdsRepository = makePostgresHouseholdsRepository(db);
  for (const household of households) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  return householdsRepository;
};
