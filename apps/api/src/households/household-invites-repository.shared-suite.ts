import { err, JOIN_CODE_LENGTH, joinCodeFrom, ok, WaitingJoinId, type HouseholdId, type MemberId, type Result } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import type { SessionsRepository } from "../sessions/ports";
import {
  alexAndSam,
  alexIdentity,
  alexSamAndRobin,
  jordanAndRiley,
  rileyId,
  robinId,
  samId,
} from "../testing/households";
import { redeemingWhileSignedIn, type InvitesWhileSignedIn } from "../testing/redeeming";
import { linkedIdentities, type Household } from "./core";
import type { HouseholdInvite, WaitingJoin } from "./household-invites-core";
import type { HouseholdInvitesRepository, HouseholdsRepository } from "./ports";

export type HouseholdInvitesSubject = {
  readonly householdsRepository: HouseholdsRepository;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly sessionsRepository: SessionsRepository;
  readonly linkMember: (householdId: HouseholdId, memberId: MemberId, identity: Identity) => Promise<void>;
};

type SignedInSubject = Omit<HouseholdInvitesSubject, "householdInvitesRepository"> & {
  readonly householdInvitesRepository: InvitesWhileSignedIn;
};

const ROUNDS_OF_EACH_RACE = 10;
const CONFIRMS_AT_ONCE = 4;

const joinCodeOf = (byte: number) => joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(byte));
const samsCode = joinCodeOf(1);
const rileysCode = joinCodeOf(2);
const newerCode = joinCodeOf(3);

const expiresAt = new Date("2026-12-30T18:00:00.000Z");
const aDayAfterExpiry = new Date("2026-12-31T18:00:00.000Z");
const inviteForSam: HouseholdInvite = { householdId: alexAndSam.id, memberId: samId, expiresAt };
const inviteForRiley: HouseholdInvite = { householdId: jordanAndRiley.id, memberId: rileyId, expiresAt };

const sam: Identity = { provider: "google", subject: "google-sam" };
const riley: Identity = { provider: "google", subject: "google-riley" };
const robin: Identity = { provider: "google", subject: "google-robin" };
const stranger: Identity = { provider: "apple", subject: "apple-stranger" };
const strangers: readonly Identity[] = ["one", "two", "three", "four"].map((subject) => ({
  provider: "apple",
  subject,
}));

const redeemedAt = new Date("2026-12-24T18:00:00.000Z");
const confirmedAt = new Date("2026-12-25T18:00:00.000Z");
const whileClosed = new Date("2026-12-24T18:14:59.999Z");
const closedUntil = new Date("2026-12-24T18:15:00.000Z");
const closedAgainUntil = new Date("2026-12-24T18:20:00.000Z");
const waitingJoinOf = (joiner: Identity, suffix: number): WaitingJoin => ({
  id: WaitingJoinId.parse(`00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`),
  joiner,
  redeemedAt,
});
const samWaiting = waitingJoinOf(sam, 1);
const samWaitingAgain = waitingJoinOf(sam, 9);
const strangerWaiting = waitingJoinOf(stranger, 2);
const lookalikesOfSam: readonly Identity[] = [
  { ...sam, subject: "google-another-sam" },
  { ...sam, provider: "apple" },
];
const strangersWaiting = strangers.map((joiner, index) => waitingJoinOf(joiner, index + 3));

const errorsOf = (results: readonly Result<void, string>[]) =>
  results.flatMap((result) => (result.ok ? [] : [result.error]));

export const describeHouseholdInvitesRepository = (
  name: string,
  makeStored: (households: readonly Household[]) => Promise<HouseholdInvitesSubject>,
) => {
  const makeSubject = async (households: readonly Household[]): Promise<SignedInSubject> => {
    const stored = await makeStored(households);
    return {
      ...stored,
      householdInvitesRepository: redeemingWhileSignedIn(stored.householdInvitesRepository, stored.sessionsRepository),
    };
  };

  const withInvitesForSamAndRiley = async () => {
    const subject = await makeSubject([alexAndSam, jordanAndRiley]);
    await subject.householdInvitesRepository.replace(inviteForSam, samsCode);
    await subject.householdInvitesRepository.replace(inviteForRiley, rileysCode);
    return subject;
  };

  const inEachRound = async (race: (subject: SignedInSubject) => Promise<void>) => {
    for (let round = 0; round < ROUNDS_OF_EACH_RACE; round += 1) {
      await race(await withInvitesForSamAndRiley());
    }
  };

  describe(`HouseholdInvitesRepository: ${name}`, () => {
    it("finds an invite by its join code or its Household, and nothing where there is none", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.cancel(jordanAndRiley.id);

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toEqual(inviteForSam);
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toEqual(inviteForSam);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toBeUndefined();
      expect(await householdInvitesRepository.findByHousehold(jordanAndRiley.id)).toBeUndefined();
    });

    it("records a waiting join on the invite, and links nobody", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();

      expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(ok(undefined));

      const waiting = { ...inviteForSam, waitingJoin: samWaiting };
      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toEqual(waiting);
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toEqual(waiting);
      expect(await householdInvitesRepository.findByHousehold(jordanAndRiley.id)).toEqual(inviteForRiley);
      expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
      expect(await householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSam);
    });

    it("records a wait only with a Session the joiner still has", async () => {
      const { householdInvitesRepository, sessionsRepository } = await makeStored([alexAndSam]);
      await householdInvitesRepository.replace(inviteForSam, samsCode, redeemedAt);
      await sessionsRepository.save("sams-phone", sam);
      for (const [index, lookalike] of lookalikesOfSam.entries()) {
        await sessionsRepository.save(`lookalike-${index}`, lookalike);
        expect(await householdInvitesRepository.redeem(samsCode, samWaiting, `lookalike-${index}`)).toEqual(err("not-signed-in"));
      }
      await sessionsRepository.endSessionsOf(sam);
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting, "sams-phone")).toEqual(err("not-signed-in"));
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toEqual(inviteForSam);

      await sessionsRepository.save("sams-tablet", sam);
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting, "sams-tablet")).toEqual(ok(undefined));
    });

    it("keeps the first person waiting: the code is dead for a second, and still good for the first", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      expect(await householdInvitesRepository.redeem(samsCode, strangerWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.redeem(samsCode, samWaitingAgain)).toEqual(ok(undefined));

      expect((await householdInvitesRepository.findByJoinCode(samsCode))?.waitingJoin).toEqual(samWaiting);
    });

    it("lets a person wait for one Household at a time, until that invite has expired", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);
      await householdInvitesRepository.redeem(rileysCode, strangerWaiting);
      for (const badCode of [newerCode, rileysCode]) {
        expect(await householdInvitesRepository.redeem(badCode, samWaiting)).toEqual(err("join-code-not-valid"));
      }
      await householdInvitesRepository.replace({ ...inviteForRiley, expiresAt: aDayAfterExpiry }, rileysCode);

      expect(await householdInvitesRepository.redeem(rileysCode, samWaitingAgain)).toEqual(
        err("already-waiting-to-join"),
      );
      expect((await householdInvitesRepository.findByHousehold(jordanAndRiley.id))?.waitingJoin).toBeUndefined();

      const onceExpired = { ...samWaitingAgain, redeemedAt: expiresAt };
      expect(await householdInvitesRepository.redeem(rileysCode, onceExpired)).toEqual(ok(undefined));
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toEqual(inviteForSam);
    });

    it("refuses to redeem or confirm once the invite has expired, and changes nothing", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);
      const onceExpired = { redeemedAt: expiresAt };

      expect(await householdInvitesRepository.redeem(samsCode, { ...samWaitingAgain, ...onceExpired })).toEqual(
        err("join-code-not-valid"),
      );
      expect(await householdInvitesRepository.redeem(rileysCode, { ...samWaitingAgain, ...onceExpired })).toEqual(
        err("join-code-not-valid"),
      );
      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, expiresAt)).toEqual(
        err("no-waiting-join"),
      );

      expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
      expect(await householdInvitesRepository.findByJoiner(sam)).toEqual({ ...inviteForSam, waitingJoin: samWaiting });
      expect(await householdInvitesRepository.findByHousehold(jordanAndRiley.id)).toEqual(inviteForRiley);
    });

    it("keeps an expired wait when its joiner redeems a code nobody holds", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      expect(await householdInvitesRepository.redeem(newerCode, { ...samWaitingAgain, redeemedAt: expiresAt })).toEqual(
        err("join-code-not-valid"),
      );

      expect((await householdInvitesRepository.findByHousehold(alexAndSam.id))?.waitingJoin).toEqual(samWaiting);
    });

    it("tells people apart who share only a sign-in provider or only a subject", async () => {
      for (const lookalike of lookalikesOfSam) {
        const { householdInvitesRepository } = await withInvitesForSamAndRiley();
        const lookalikeWaiting = waitingJoinOf(lookalike, 2);
        await householdInvitesRepository.redeem(samsCode, samWaiting);
        expect(await householdInvitesRepository.redeem(samsCode, lookalikeWaiting)).toEqual(err("join-code-not-valid"));
        await householdInvitesRepository.redeem(rileysCode, lookalikeWaiting);
        const lookalikesWait = { ...inviteForRiley, waitingJoin: lookalikeWaiting };

        expect(await householdInvitesRepository.findByJoiner(sam)).toEqual({ ...inviteForSam, waitingJoin: samWaiting });
        expect(await householdInvitesRepository.findByJoiner(lookalike)).toEqual(lookalikesWait);
        expect(await householdInvitesRepository.withdraw(sam)).toEqual(ok(undefined));

        expect(await householdInvitesRepository.findByJoiner(sam)).toBeUndefined();
        expect(await householdInvitesRepository.findByJoiner(lookalike)).toEqual(lookalikesWait);
      }
    });

    it("clears only the redeemer's own expired wait, not a lookalike's", async () => {
      for (const lookalike of lookalikesOfSam) {
        const { householdInvitesRepository } = await withInvitesForSamAndRiley();
        const lookalikeWaiting = waitingJoinOf(lookalike, 2);
        await householdInvitesRepository.redeem(rileysCode, lookalikeWaiting);
        await householdInvitesRepository.replace({ ...inviteForSam, expiresAt: aDayAfterExpiry }, samsCode);

        const onceRileysExpired = { ...samWaiting, redeemedAt: expiresAt };
        expect(await householdInvitesRepository.redeem(samsCode, onceRileysExpired)).toEqual(ok(undefined));

        expect((await householdInvitesRepository.findByHousehold(jordanAndRiley.id))?.waitingJoin).toEqual(
          lookalikeWaiting,
        );
      }
    });

    it("never keeps one join code for two Households", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();

      await expect(householdInvitesRepository.replace(inviteForRiley, samsCode)).rejects.toThrow();

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toEqual(inviteForSam);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("keeps one invite per Household: a new one ends the old one's code and waiting join", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);
      const newer = { ...inviteForSam, expiresAt: aDayAfterExpiry };

      await householdInvitesRepository.replace(newer, newerCode);

      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(err("no-waiting-join"));
      expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.findByJoinCode(newerCode)).toEqual(newer);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("cancels a Household's invite once, with its waiting join, leaving another Household's alone", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      expect(await householdInvitesRepository.cancel(alexAndSam.id)).toEqual(ok(undefined));
      expect(await householdInvitesRepository.cancel(alexAndSam.id)).toEqual(err("no-household-invite"));

      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(err("no-waiting-join"));
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("confirms by linking the joiner to the invited Member, keeping the rest of the Household, and spends the code", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdsRepository.updateMembers(alexAndSam, [{ id: samId, email: "sam@example.com" }]);
      await householdsRepository.setLoveLanguages(alexAndSam, alexIdentity, samId, ["quality-time"]);
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(ok(undefined));

      expect(await householdsRepository.findByIdentity(sam)).toEqual({
        ...alexAndSam,
        members: [
          alexAndSam.members[0],
          { id: samId, name: "Sam", email: "sam@example.com", loveLanguages: ["quality-time"], identity: sam },
        ],
      });
      expect(await householdsRepository.findById(jordanAndRiley.id)).toEqual(jordanAndRiley);
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, strangerWaiting)).toEqual(err("join-code-not-valid"));
    });

    it("links the invited Member when another Member is unlinked too", async () => {
      const { householdsRepository, householdInvitesRepository } = await makeSubject([alexSamAndRobin]);
      await householdInvitesRepository.replace({ ...inviteForSam, memberId: robinId }, newerCode);
      await householdInvitesRepository.redeem(newerCode, strangerWaiting);

      await householdInvitesRepository.confirm(alexSamAndRobin.id, strangerWaiting.id, confirmedAt);

      expect((await householdsRepository.findById(alexSamAndRobin.id))?.members).toEqual([
        ...alexAndSam.members,
        { id: robinId, name: "Robin", identity: stranger },
      ]);
    });

    it("confirms only the waiting join it names, and only for that join's Household", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, strangerWaiting);

      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(err("no-waiting-join"));
      expect(await householdInvitesRepository.confirm(jordanAndRiley.id, strangerWaiting.id, confirmedAt)).toEqual(
        err("no-waiting-join"),
      );

      expect(await householdsRepository.findByIdentity(stranger)).toBeUndefined();
      expect((await householdInvitesRepository.findByJoinCode(samsCode))?.waitingJoin).toEqual(strangerWaiting);
    });

    it("declines by ending the invite, so its code is dead for everyone", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, strangerWaiting);

      expect(await householdInvitesRepository.decline(alexAndSam.id, strangerWaiting.id)).toEqual(ok(undefined));

      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toBeUndefined();
      expect(await householdInvitesRepository.findByJoiner(stranger)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, strangerWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSam);
    });

    it("declines only the waiting join it names, and only for that join's Household", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      expect(await householdInvitesRepository.decline(alexAndSam.id, strangerWaiting.id)).toEqual(err("no-waiting-join"));
      expect(await householdInvitesRepository.decline(jordanAndRiley.id, samWaiting.id)).toEqual(err("no-waiting-join"));

      expect((await householdInvitesRepository.findByJoinCode(samsCode))?.waitingJoin).toEqual(samWaiting);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("withdraws only that person's waiting join, once, and keeps the code working", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);
      await householdInvitesRepository.redeem(rileysCode, strangerWaiting);

      expect(await householdInvitesRepository.withdraw(sam)).toEqual(ok(undefined));
      expect(await householdInvitesRepository.withdraw(sam)).toEqual(err("no-waiting-join"));

      expect(await householdInvitesRepository.findByJoiner(sam)).toBeUndefined();
      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(err("no-waiting-join"));
      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toEqual(inviteForSam);
      expect(await householdInvitesRepository.redeem(samsCode, samWaitingAgain)).toEqual(ok(undefined));
      expect(await householdInvitesRepository.findByJoiner(stranger)).toEqual({
        ...inviteForRiley,
        waitingJoin: strangerWaiting,
      });
    });

    it("never stores, redeems or confirms an invite over a Member who is linked by then", async () => {
      const { householdsRepository, householdInvitesRepository, linkMember } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(rileysCode, strangerWaiting);
      await linkMember(alexAndSam.id, samId, sam);
      await linkMember(jordanAndRiley.id, rileyId, riley);

      expect(await householdInvitesRepository.replace(inviteForSam, newerCode)).toEqual(err("member-already-linked"));
      expect(await householdInvitesRepository.redeem(samsCode, waitingJoinOf(robin, 9))).toEqual(
        err("join-code-not-valid"),
      );
      expect(await householdInvitesRepository.confirm(jordanAndRiley.id, strangerWaiting.id, confirmedAt)).toEqual(
        err("no-waiting-join"),
      );

      expect((await householdsRepository.findByIdentity(sam))?.id).toBe(alexAndSam.id);
      expect((await householdsRepository.findByIdentity(riley))?.id).toBe(jordanAndRiley.id);
      expect(await householdsRepository.findByIdentity(stranger)).toBeUndefined();
    });

    it("ends the waiting join of a person linked elsewhere by then, leaving the code for the person it's meant for", async () => {
      const { householdsRepository, householdInvitesRepository, linkMember } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, strangerWaiting);
      await householdInvitesRepository.redeem(rileysCode, waitingJoinOf(robin, 9));
      await linkMember(jordanAndRiley.id, rileyId, stranger);

      expect(await householdInvitesRepository.confirm(alexAndSam.id, strangerWaiting.id, confirmedAt)).toEqual(
        err("identity-already-linked"),
      );

      expect(await householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSam);
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toEqual(inviteForSam);
      expect((await householdInvitesRepository.findByJoiner(robin))?.householdId).toBe(jordanAndRiley.id);
      expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(ok(undefined));
    });

    it("keeps one person waiting when several redeem the same code at once", async () => {
      await inEachRound(async ({ householdInvitesRepository }) => {
        const redeemed = await Promise.all(
          strangersWaiting.map((waitingJoin) => householdInvitesRepository.redeem(samsCode, waitingJoin)),
        );

        expect(errorsOf(redeemed)).toEqual(["join-code-not-valid", "join-code-not-valid", "join-code-not-valid"]);
        const winner = strangersWaiting[redeemed.findIndex((result) => result.ok)];
        expect((await householdInvitesRepository.findByJoinCode(samsCode))?.waitingJoin).toEqual(winner);
      });
    });

    it("keeps a person waiting for one Household when they redeem two Households' codes at once", async () => {
      await inEachRound(async ({ householdInvitesRepository }) => {
        const redeemed = await Promise.all([
          householdInvitesRepository.redeem(samsCode, samWaiting),
          householdInvitesRepository.redeem(rileysCode, samWaitingAgain),
        ]);

        expect(errorsOf(redeemed)).toEqual(["already-waiting-to-join"]);
        const invites = await Promise.all([alexAndSam, jordanAndRiley].map(({ id }) => householdInvitesRepository.findByHousehold(id)));
        expect(invites.map((invite) => invite?.waitingJoin?.joiner)).toEqual(redeemed.map((result) => (result.ok ? sam : undefined)));
      });
    });

    it("lets one confirm win when several are tried at once", async () => {
      await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
        await householdInvitesRepository.redeem(samsCode, samWaiting);

        const confirmed = await Promise.all(
          Array.from({ length: CONFIRMS_AT_ONCE }, () =>
            householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt),
          ),
        );

        expect(errorsOf(confirmed)).toEqual(["no-waiting-join", "no-waiting-join", "no-waiting-join"]);
        const household = await householdsRepository.findById(alexAndSam.id);
        expect(household && linkedIdentities(household)).toEqual([alexIdentity, sam]);
      });
    });

    it("either cancels or confirms when both are tried at once, never both", async () => {
      await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
        await householdInvitesRepository.redeem(samsCode, samWaiting);

        const [cancelled, confirmed] = await Promise.all([
          householdInvitesRepository.cancel(alexAndSam.id),
          householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt),
        ]);

        expect(cancelled.ok).toBe(!confirmed.ok);
        expect((await householdsRepository.findByIdentity(sam)) !== undefined).toBe(confirmed.ok);
      });
    });

    it("either confirms or ends a waiting join when a confirm races a decline or a withdrawal, never both", async () => {
      const endings: readonly ((invites: InvitesWhileSignedIn) => Promise<Result<void, string>>)[] = [
        (invites) => invites.decline(alexAndSam.id, samWaiting.id),
        (invites) => invites.withdraw(sam),
      ];
      for (const end of endings) {
        await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
          await householdInvitesRepository.redeem(samsCode, samWaiting);

          const [ended, confirmed] = await Promise.all([
            end(householdInvitesRepository),
            householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt),
          ]);

          expect(errorsOf([ended, confirmed])).toEqual(["no-waiting-join"]);
          expect((await householdsRepository.findByIdentity(sam)) !== undefined).toBe(confirmed.ok);
        });
      }
    });

    it("either replaces or confirms when both are tried at once, never both", async () => {
      await inEachRound(async ({ householdInvitesRepository }) => {
        await householdInvitesRepository.redeem(samsCode, samWaiting);

        const [confirmed, replaced] = await Promise.all([
          householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt),
          householdInvitesRepository.replace(inviteForSam, newerCode),
        ]);

        expect(replaced.ok).toBe(!confirmed.ok);
        expect(await householdInvitesRepository.findByJoinCode(newerCode)).toEqual(
          replaced.ok ? inviteForSam : undefined,
        );
      });
    });

    it("leaves nobody waiting on an ended invite when a redeem races a cancel, a new invite or a deletion", async () => {
      const endings: readonly ((subject: SignedInSubject) => Promise<unknown>)[] = [
        ({ householdInvitesRepository }) => householdInvitesRepository.cancel(alexAndSam.id),
        ({ householdInvitesRepository }) => householdInvitesRepository.replace(inviteForSam, newerCode),
        ({ householdsRepository }) => householdsRepository.deleteHousehold(alexAndSam.id),
      ];
      for (const end of endings) {
        await inEachRound(async (subject) => {
          const { householdInvitesRepository } = subject;
          const [redeemed] = await Promise.all([householdInvitesRepository.redeem(samsCode, samWaiting), end(subject)]);

          expect([ok(undefined), err("join-code-not-valid")]).toContainEqual(redeemed);
          expect((await householdInvitesRepository.findByHousehold(alexAndSam.id))?.waitingJoin).toBeUndefined();
          expect(await householdInvitesRepository.redeem(samsCode, samWaiting)).toEqual(err("join-code-not-valid"));
        });
      }
    });

    it("closes a Household to joiners until the time given: its invite ends, and no other is stored", async () => {
      const { householdInvitesRepository: invites } = await withInvitesForSamAndRiley();

      expect(await invites.closeToJoiners(alexAndSam.id, alexIdentity, closedUntil)).toEqual(ok(undefined));

      expect(await invites.replace(inviteForSam, newerCode, whileClosed)).toEqual(err("household-being-deleted"));
      expect(await invites.findByHousehold(alexAndSam.id)).toBeUndefined();
      expect(await invites.findByHousehold(jordanAndRiley.id)).toEqual(inviteForRiley);
      expect(await invites.replace(inviteForRiley, rileysCode, whileClosed)).toEqual(ok(undefined));
      expect(await invites.replace(inviteForSam, newerCode, closedUntil)).toEqual(ok(undefined));
    });

    it("stays closed to joiners until the later time once closed again, or until the Household is gone", async () => {
      const { householdsRepository, householdInvitesRepository: invites } = await withInvitesForSamAndRiley();
      await invites.closeToJoiners(alexAndSam.id, alexIdentity, closedUntil);

      expect(await invites.closeToJoiners(alexAndSam.id, alexIdentity, closedAgainUntil)).toEqual(ok(undefined));

      expect(await invites.replace(inviteForSam, newerCode, closedUntil)).toEqual(err("household-being-deleted"));
      expect(await invites.replace(inviteForSam, newerCode, closedAgainUntil)).toEqual(ok(undefined));
      await householdsRepository.deleteHousehold(alexAndSam.id);
      expect(await invites.replace(inviteForSam, newerCode, closedUntil)).toEqual(err("household-gone"));
    });

    it("won't close a Household to joiners while anyone else is linked, but ends its invite", async () => {
      const { householdInvitesRepository: invites, linkMember } = await makeSubject([alexSamAndRobin]);
      await linkMember(alexSamAndRobin.id, samId, sam);
      const inviteForRobin = { ...inviteForSam, memberId: robinId };
      await invites.replace(inviteForRobin, newerCode);

      expect(await invites.closeToJoiners(alexSamAndRobin.id, alexIdentity, closedUntil)).toEqual(err("other-member-linked"));

      expect(await invites.findByHousehold(alexSamAndRobin.id)).toBeUndefined();
      expect(await invites.replace(inviteForRobin, newerCode, whileClosed)).toEqual(ok(undefined));
    });

    it("forgets the invite and waiting join of a deleted Household, and keeps no new one for it", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, samWaiting);

      await householdsRepository.deleteHousehold(alexAndSam.id);

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toBeUndefined();
      expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toBeUndefined();
      expect(await householdInvitesRepository.confirm(alexAndSam.id, samWaiting.id, confirmedAt)).toEqual(err("no-waiting-join"));
      expect(await householdInvitesRepository.redeem(samsCode, strangerWaiting)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.replace(inviteForSam, newerCode)).toEqual(err("household-gone"));
      expect(await householdInvitesRepository.redeem(rileysCode, samWaiting)).toEqual(ok(undefined));
    });
  });
};
