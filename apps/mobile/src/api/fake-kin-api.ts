import {
  EXPORTS_PER_MINUTE,
  HouseholdId,
  err,
  MemberId,
  ok,
  type HouseholdView,
  type IdentityProvider,
  type MemberView,
} from "@kin/shared";
import type { KinApi } from "./ports";

// An in-memory stand-in for the Kin API, following the same rules: only
// identity tokens registered for the provider they're sent as sign in, and
// each session sees only its own Household.
export const makeFakeKinApi = () => {
  const identityTokens = new Map<string, IdentityProvider>();
  const sessions = new Map<string, string>(); // session token → identity token
  const households = new Map<string, HouseholdView>(); // identity token → Household
  // true makes every call fail as unreachable; a set makes only those calls fail.
  let unreachable: boolean | ReadonlySet<keyof KinApi> = false;
  const cannotReach = (call: keyof KinApi) =>
    unreachable === true || (unreachable !== false && unreachable.has(call));
  // The time every export is stamped with.
  const exportedAt = "2026-11-01T09:30:00.000Z";
  const exportsBy = new Map<string, number>(); // identity token → exports
  let issued = 0;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  const api: KinApi = {
    signIn: async ({ provider, identityToken }) => {
      if (cannotReach("signIn")) return err("unreachable");
      if (identityTokens.get(identityToken) !== provider) return err("invalid-identity-token");
      const sessionToken = `session-token-${nextUuid()}`;
      sessions.set(sessionToken, identityToken);
      return ok({ sessionToken });
    },

    getHousehold: async (sessionToken) => {
      if (cannotReach("getHousehold")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const household = households.get(identity);
      return household ? ok(household) : err("household-not-set-up");
    },

    setUpHousehold: async (sessionToken, setup) => {
      if (cannotReach("setUpHousehold")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      if (households.has(identity)) return err("household-already-set-up");
      const household: HouseholdView = {
        id: HouseholdId.parse(nextUuid()),
        language: setup.language,
        members: [
          { id: MemberId.parse(nextUuid()), name: setup.yourName, linked: true, you: true },
          ...setup.otherMembers.map(({ name, email }) => ({
            id: MemberId.parse(nextUuid()),
            name,
            ...(email ? { email } : {}),
            linked: false,
            you: false,
          })),
        ],
      };
      households.set(identity, household);
      return ok(household);
    },

    updateHousehold: async (sessionToken, changes) => {
      if (cannotReach("updateHousehold")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const household = households.get(identity);
      if (!household) return err("household-not-set-up");

      const memberIds = new Set(household.members.map(({ id }) => id));
      if (changes.members.some(({ id }) => !memberIds.has(id))) {
        return err("member-not-in-household");
      }
      // The API's email-owned-by-member rule needs a second linked Member,
      // which v1 can't create, so the fake (like the HTTP adapter) leaves it
      // out until v2's partner invite.

      const edit = (member: MemberView): MemberView => {
        const change = changes.members.find(({ id }) => id === member.id);
        if (!change) return member;
        const { email: previous, ...withoutEmail } = member;
        const email = change.email === undefined ? previous : change.email;
        return {
          ...withoutEmail,
          name: change.name ?? member.name,
          ...(email ? { email } : {}),
        };
      };
      const updated: HouseholdView = { ...household, members: household.members.map(edit) };
      households.set(identity, updated);
      return ok(updated);
    },

    deleteHousehold: async (sessionToken) => {
      if (cannotReach("deleteHousehold")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const deleted = households.delete(identity);
      // v1's fake Households have one linked Member, the caller, so ending
      // their sessions ends every Member's. Like the API, it ends them even
      // when there's no Household left, as after a deletion cut short.
      for (const [token, owner] of [...sessions]) {
        if (owner === identity) sessions.delete(token);
      }
      return deleted ? ok(undefined) : err("household-not-set-up");
    },

    // The real API adds a section for each module that keeps Household data;
    // so far none does beyond the Household itself.
    exportHousehold: async (sessionToken) => {
      if (cannotReach("exportHousehold")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const household = households.get(identity);
      if (!household) return err("household-not-set-up");
      // Like the API's per-minute limit, without the minute: tests are short.
      const exported = (exportsBy.get(identity) ?? 0) + 1;
      exportsBy.set(identity, exported);
      if (exported > EXPORTS_PER_MINUTE) return err("rate-limited");
      return ok({
        exportedAt,
        household: {
          id: household.id,
          language: household.language,
          members: household.members.map(({ id, name, email, linked }) => ({
            id,
            name,
            ...(email ? { email } : {}),
            linked,
          })),
        },
        sections: {},
      });
    },
  };

  return {
    ...api,
    // In this fake an identity token stands for one person, so signing in
    // again with the same token is the same account signing in again.
    registerIdentityToken: (identityToken: string, provider: IdentityProvider) => {
      identityTokens.set(identityToken, provider);
    },
    setUnreachable: (value: boolean | ReadonlySet<keyof KinApi>) => {
      unreachable = value;
    },
  };
};

export type FakeKinApi = ReturnType<typeof makeFakeKinApi>;
