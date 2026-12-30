import type { Kysely } from "kysely";
import { afterAll, beforeAll } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import type { Database } from "../postgres/database";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { storeHouseholds } from "../testing/postgres-households";
import { describeDeviceTokensRepository } from "./device-tokens-repository.shared-suite";
import { devicesExportSection, devicesOwnerSubject } from "./household-data-subject";
import { makePostgresDeviceTokensRepository } from "./postgres-device-tokens-repository";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

describeDeviceTokensRepository("Postgres", async (households) => {
  const householdsRepository = await storeHouseholds(db, households);
  return {
    repository: makePostgresDeviceTokensRepository(db),
    deleteHousehold: (household) => householdsRepository.deleteHousehold(household.id),
  };
});

describeHouseholdDataOwner(
  "Devices over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return devicesOwnerSubject({
      deviceTokensRepository: makePostgresDeviceTokensRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  devicesExportSection,
);
