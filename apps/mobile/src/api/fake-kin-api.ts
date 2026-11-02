import {
  HouseholdId,
  err,
  MemberId,
  ok,
  type HouseholdView,
  type MemberView,
} from "@kin/shared";
import type { KinApi } from "./ports";

// An in-memory stand-in for the Kin API, following the same rules: only
// registered identity tokens sign in, and each session sees only its own
// Household.
export const makeFakeKinApi = () => {
  const identityTokens = new Set<string>();
  const sessions = new Map<string, string>(); // session token → identity token
  const households = new Map<string, HouseholdView>(); // identity token → Household
  // true makes every call fail as unreachable; a set makes only those calls fail.
  let unreachable: boolean | ReadonlySet<keyof KinApi> = false;
  const cannotReach = (call: keyof KinApi) =>
    unreachable === true || (unreachable !== false && unreachable.has(call));
  let issued = 0;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  const api: KinApi = {
    signIn: async ({ identityToken }) => {
      if (cannotReach("signIn")) return err("unreachable");
      if (!identityTokens.has(identityToken)) return err("invalid-identity-token");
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
      // As the API rules: a linked Member's email is theirs to change. This
      // fake links only you, so the rule can't trigger here yet.
      const takesLinkedEmail = changes.members.some(({ id, email }) => {
        const member = household.members.find((candidate) => candidate.id === id);
        const changesEmail = email !== undefined && (email ?? undefined) !== member?.email;
        return member?.linked && !member.you && changesEmail;
      });
      if (takesLinkedEmail) return err("email-owned-by-member");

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
  };

  return {
    ...api,
    registerIdentityToken: (identityToken: string) => {
      identityTokens.add(identityToken);
    },
    setUnreachable: (value: boolean | ReadonlySet<keyof KinApi>) => {
      unreachable = value;
    },
  };
};

export type FakeKinApi = ReturnType<typeof makeFakeKinApi>;
