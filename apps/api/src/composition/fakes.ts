import { DEV_IDENTITY_TOKEN } from "@kin/shared";
import { makeFakeCouplesRepository } from "../couples/fake-couples-repository";
import { makeCouples } from "../couples/shell";
import type { ServerDeps } from "../http/server";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeSessions } from "../sessions/shell";

// Every port faked and in memory: local app development and the end-to-end
// smoke test need no Postgres or cloud services. Sign in with the dev identity
// token, then set up a Couple as a new user would.
export const composeWithFakes = (): ServerDeps => {
  const identityVerifier = makeFakeIdentityVerifier();
  identityVerifier.register(DEV_IDENTITY_TOKEN, { provider: "apple", subject: "dev-user" });

  return {
    sessions: makeSessions({
      identityVerifier,
      // Real random tokens: this backend can be reachable from the local
      // network, where sequential fake tokens would be guessable.
      tokenGenerator: makeCryptoTokenGenerator(),
      sessionsRepository: makeFakeSessionsRepository(),
    }),
    couples: makeCouples({
      couplesRepository: makeFakeCouplesRepository(),
      idGenerator: makeFakeIdGenerator(),
    }),
  };
};
