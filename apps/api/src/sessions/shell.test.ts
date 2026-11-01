import { describe, expect, it } from "vitest";
import { makeFakeIdentityVerifier } from "./fake-identity-verifier";
import { makeFakeSessionsRepository } from "./fake-sessions-repository";
import { makeFakeTokenGenerator } from "./fake-token-generator";
import { makeSessions } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;

const sessionsWith = (identityVerifier = makeFakeIdentityVerifier()) =>
  makeSessions({
    identityVerifier,
    tokenGenerator: makeFakeTokenGenerator(),
    sessionsRepository: makeFakeSessionsRepository(),
  });

describe("signIn", () => {
  it("issues a session token that identifies the signed-in user", async () => {
    const identityVerifier = makeFakeIdentityVerifier();
    identityVerifier.register("alex-apple-token", alex);
    const sessions = sessionsWith(identityVerifier);

    const signedIn = await sessions.signIn({
      provider: "apple",
      identityToken: "alex-apple-token",
    });
    if (!signedIn.ok) throw new Error(signedIn.error);

    expect(await sessions.identityFor(signedIn.value.sessionToken)).toEqual({
      ok: true,
      value: alex,
    });
  });

  it("refuses an identity token the provider doesn't vouch for", async () => {
    expect(
      await sessionsWith().signIn({ provider: "apple", identityToken: "forged" }),
    ).toEqual({ ok: false, error: "invalid-identity-token" });
  });
});

describe("identityFor", () => {
  it("reports unknown-session for a token that was never issued", async () => {
    expect(await sessionsWith().identityFor("made-up")).toEqual({
      ok: false,
      error: "unknown-session",
    });
  });
});
