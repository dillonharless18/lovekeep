import {
  err,
  ok,
  type Result,
  type SignInRequest,
  type SignInResponse,
} from "@lovekeep/shared";
import { makeAccessOwner } from "../households/access-owner";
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

  householdData: makeAccessOwner("sessions", deps.sessionsRepository.endSessionsOf),
});

export type Sessions = ReturnType<typeof makeSessions>;
