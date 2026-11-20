import type { HouseholdDataOwnerSubject } from "../households/household-data-owner.shared-suite";
import type { ExportSectionContract } from "../households/household-data-owner.shared-suite";
import { makeFakeIdentityVerifier } from "./fake-identity-verifier";
import { makeFakeTokenGenerator } from "./fake-token-generator";
import type { SessionsRepository } from "./ports";
import { makeSessions } from "./shell";

// Sessions keeps no export section: its rows are token hashes, not the
// Household's to keep.
export const sessionsExportSection: ExportSectionContract = "none";

// Sessions' part in deleting a Household, over whichever repository the test
// gives it: the Household's linked Members sign in, and once it's deleted
// none of their sessions work.
export const sessionsOwnerSubject = (
  sessionsRepository: SessionsRepository,
): HouseholdDataOwnerSubject => {
  const identityVerifier = makeFakeIdentityVerifier();
  const sessions = makeSessions({
    identityVerifier,
    tokenGenerator: makeFakeTokenGenerator(),
    sessionsRepository,
  });
  const tokensBySubject = new Map<string, readonly string[]>();

  return {
    owner: sessions.householdData,
    // Sessions keeps nothing private to one Member.
    privateEntries: "none",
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
  };
};
