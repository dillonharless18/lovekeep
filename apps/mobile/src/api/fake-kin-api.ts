import {
  CoupleId,
  err,
  MemberId,
  ok,
  type CoupleView,
  type MemberView,
} from "@kin/shared";
import type { KinApi } from "./ports";

// An in-memory stand-in for the Kin API, following the same rules: only
// registered identity tokens sign in, and each session sees only its own
// Couple.
export const makeFakeKinApi = () => {
  const identityTokens = new Set<string>();
  const sessions = new Map<string, string>(); // session token → identity token
  const couples = new Map<string, CoupleView>(); // identity token → Couple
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

    getCouple: async (sessionToken) => {
      if (cannotReach("getCouple")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const couple = couples.get(identity);
      return couple ? ok(couple) : err("couple-not-set-up");
    },

    setUpCouple: async (sessionToken, setup) => {
      if (cannotReach("setUpCouple")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      if (couples.has(identity)) return err("couple-already-set-up");
      const couple: CoupleView = {
        id: CoupleId.parse(nextUuid()),
        language: setup.language,
        members: [
          { id: MemberId.parse(nextUuid()), name: setup.yourName, linked: true, you: true },
          {
            id: MemberId.parse(nextUuid()),
            name: setup.partnerName,
            ...(setup.partnerEmail ? { email: setup.partnerEmail } : {}),
            linked: false,
            you: false,
          },
        ],
      };
      couples.set(identity, couple);
      return ok(couple);
    },

    updateCouple: async (sessionToken, changes) => {
      if (cannotReach("updateCouple")) return err("unreachable");
      const identity = sessions.get(sessionToken);
      if (!identity) return err("signed-out");
      const couple = couples.get(identity);
      if (!couple) return err("couple-not-set-up");

      const edit = (member: MemberView): MemberView => {
        if (member.you) return { ...member, name: changes.yourName ?? member.name };
        const { email: previous, ...withoutEmail } = member;
        const email = changes.partnerEmail === undefined ? previous : changes.partnerEmail;
        return {
          ...withoutEmail,
          name: changes.partnerName ?? member.name,
          ...(email ? { email } : {}),
        };
      };
      const updated: CoupleView = {
        ...couple,
        members: [edit(couple.members[0]), edit(couple.members[1])],
      };
      couples.set(identity, updated);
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
