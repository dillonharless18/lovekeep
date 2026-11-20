import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeIdentityVerifier } from "./fake-identity-verifier";
import { makeFakeSessionsRepository } from "./fake-sessions-repository";
import { makeFakeTokenGenerator } from "./fake-token-generator";
import { makeSessions } from "./shell";

// Sessions' part in deleting a Household: the Household's linked Members sign
// in, and once it's deleted none of their sessions work.
describeHouseholdDataOwner("Sessions", async () => {
  const identityVerifier = makeFakeIdentityVerifier();
  const sessions = makeSessions({
    identityVerifier,
    tokenGenerator: makeFakeTokenGenerator(),
    sessionsRepository: makeFakeSessionsRepository(),
  });
  const tokensBySubject = new Map<string, string[]>();

  return {
    owner: sessions.householdData,
    keepDataFor: async (household) => {
      for (const { identity } of household.members) {
        if (!identity) continue;
        identityVerifier.register(`${identity.subject}-token`, identity);
        const signedIn = await sessions.signIn({
          provider: identity.provider,
          identityToken: `${identity.subject}-token`,
        });
        if (!signedIn.ok) throw new Error(signedIn.error);
        const tokens = tokensBySubject.get(identity.subject) ?? [];
        tokensBySubject.set(identity.subject, [...tokens, signedIn.value.sessionToken]);
      }
    },
    holdsDataFor: async (household) => {
      const tokens = household.members.flatMap(({ identity }) =>
        identity ? (tokensBySubject.get(identity.subject) ?? []) : [],
      );
      const found = await Promise.all(tokens.map((token) => sessions.identityFor(token)));
      return found.some(({ ok }) => ok);
    },
    // Session tokens aren't the Household's to keep, so there's no section.
  };
});
