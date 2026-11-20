import { systemClock } from "../clock/system-clock";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeHouseholds } from "../households/shell";
import { householdDataOwners } from "./household-data-owners";
import type { ServerDeps } from "../http/server";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { connectDatabase, migrateToLatest } from "../postgres/database";
import { makeAppleIdentityVerifier } from "../sessions/apple-identity-verifier";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeGoogleIdentityVerifier } from "../sessions/google-identity-verifier";
import { makeIdentityVerifierByProvider } from "../sessions/identity-verifier-by-provider";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makeSessions } from "../sessions/shell";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { makeTopics } from "../topics/shell";

export const composeWithPostgres = async (config: {
  readonly databaseUrl: string;
  readonly appleAudiences: readonly string[];
  readonly googleAudiences: readonly string[];
}): Promise<ServerDeps> => {
  const db = connectDatabase(config.databaseUrl);
  await migrateToLatest(db);

  const sessions = makeSessions({
    identityVerifier: makeIdentityVerifierByProvider({
      apple: makeAppleIdentityVerifier({ audiences: config.appleAudiences }),
      google: makeGoogleIdentityVerifier({ audiences: config.googleAudiences }),
    }),
    tokenGenerator: makeCryptoTokenGenerator(),
    sessionsRepository: makePostgresSessionsRepository(db),
  });

  const householdsRepository = makePostgresHouseholdsRepository(db);
  const idGenerator = makeCryptoIdGenerator();
  const topics = makeTopics({
    households: householdsRepository,
    topicsRepository: makePostgresTopicsRepository(db),
    idGenerator,
    clock: systemClock,
  });

  return {
    sessions,
    households: makeHouseholds({
      householdsRepository,
      idGenerator,
      clock: systemClock,
      dataOwners: householdDataOwners({ sessions, topics }),
    }),
    topics,
  };
};
