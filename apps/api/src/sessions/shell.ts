import {
  err,
  ok,
  type Result,
  type SignInRequest,
  type SignInResponse,
} from "@kin/shared";
import type { ExternalIdentity } from "./core";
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
    return ok({ sessionToken });
  },

  identityFor: async (
    sessionToken: string,
  ): Promise<Result<ExternalIdentity, "unknown-session">> => {
    const identity = await deps.sessionsRepository.findIdentity(sessionToken);
    return identity ? ok(identity) : err("unknown-session");
  },
});

export type Sessions = ReturnType<typeof makeSessions>;
