import {
  err,
  ok,
  type Result,
  type SignInRequest,
  type SignInResponse,
} from "@kin/shared";
import type { HouseholdDataOwner } from "../households/ports";
import { MAX_SESSIONS_PER_IDENTITY, type Identity } from "./core";
import type { IdentityVerifier, SessionsRepository, TokenGenerator } from "./ports";

export type SessionsDeps = {
  readonly identityVerifier: IdentityVerifier;
  readonly tokenGenerator: TokenGenerator;
  readonly sessionsRepository: SessionsRepository;
};

export const makeSessions = (deps: SessionsDeps) => ({
  signIn: async (
    request: SignInRequest,
  ): Promise<Result<SignInResponse, "invalid-identity-token">> => {
    const verified = await deps.identityVerifier.verify(
      request.provider,
      request.identityToken,
    );
    if (!verified.ok) return verified;

    const sessionToken = deps.tokenGenerator.newToken();
    await deps.sessionsRepository.save(sessionToken, verified.value);
    await deps.sessionsRepository.keepNewest(verified.value, MAX_SESSIONS_PER_IDENTITY);
    return ok({ sessionToken });
  },

  identityFor: async (
    sessionToken: string,
  ): Promise<Result<Identity, "unknown-session">> => {
    const identity = await deps.sessionsRepository.findIdentity(sessionToken);
    return identity ? ok(identity) : err("unknown-session");
  },

  // Deleting a Household signs out every one of its linked Members, on every
  // device, so no old session can reach anything. Sessions hold only token
  // hashes, which aren't the Household's to keep, so they have no export
  // section.
  householdData: {
    module: "sessions",
    deleteHouseholdData: async (household) => {
      for (const { identity } of household.members) {
        if (identity) await deps.sessionsRepository.endSessionsOf(identity);
      }
    },
  } satisfies HouseholdDataOwner,
});

export type Sessions = ReturnType<typeof makeSessions>;
