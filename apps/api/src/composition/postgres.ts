import { systemClock } from "../clock/system-clock";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeHouseholds } from "../households/shell";
import { householdDataOwners } from "./household-data-owners";
import type { ServerDeps } from "../http/server";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { connectDatabase, migrateToLatest } from "../postgres/database";
import { makeAppleIdentityVerifier } from "../sessions/apple-identity-verifier";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makeSessions } from "../sessions/shell";

export const composeWithPostgres = async (config: {
  readonly databaseUrl: string;
  readonly appleAudiences: readonly string[];
}): Promise<ServerDeps> => {
  const db = connectDatabase(config.databaseUrl);
  await migrateToLatest(db);

  const sessions = makeSessions({
    identityVerifier: makeAppleIdentityVerifier({ audiences: config.appleAudiences }),
    tokenGenerator: makeCryptoTokenGenerator(),
    sessionsRepository: makePostgresSessionsRepository(db),
  });

  return {
    sessions,
    households: makeHouseholds({
      householdsRepository: makePostgresHouseholdsRepository(db),
      idGenerator: makeCryptoIdGenerator(),
      clock: systemClock,
      dataOwners: householdDataOwners({ sessions }),
    }),
  };
};
