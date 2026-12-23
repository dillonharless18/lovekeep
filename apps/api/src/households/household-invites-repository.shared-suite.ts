import { err, JOIN_CODE_LENGTH, ok, type Result } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexIdentity, alexSamAndRobin, jordanAndRiley, rileyId, robinId, samId } from "../testing/households";
import { linkedIdentities, type Household } from "./core";
import { joinCodeFrom, type HouseholdInvite } from "./household-invites-core";
import type { HouseholdInvitesRepository, HouseholdsRepository } from "./ports";

export type HouseholdInvitesSubject = {
  readonly householdsRepository: HouseholdsRepository;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
};

const ROUNDS_OF_EACH_RACE = 10;

const joinCodeOf = (byte: number) => joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(byte));
const samsCode = joinCodeOf(1);
const rileysCode = joinCodeOf(2);
const newerCode = joinCodeOf(3);

const expiresAt = new Date("2026-12-30T18:00:00.000Z");
const inviteForSam: HouseholdInvite = { householdId: alexAndSam.id, memberId: samId, expiresAt };
const inviteForRiley: HouseholdInvite = { householdId: jordanAndRiley.id, memberId: rileyId, expiresAt };

const sam: Identity = { provider: "google", subject: "google-sam" };
const stranger: Identity = { provider: "apple", subject: "apple-stranger" };
const strangers: readonly Identity[] = ["one", "two", "three", "four"].map((subject) => ({
  provider: "apple",
  subject,
}));

const errorsOf = (results: readonly Result<void, string>[]) =>
  results.flatMap((result) => (result.ok ? [] : [result.error]));

export const describeHouseholdInvitesRepository = (
  name: string,
  makeSubject: (households: readonly Household[]) => Promise<HouseholdInvitesSubject>,
) => {
  const withInvitesForSamAndRiley = async () => {
    const subject = await makeSubject([alexAndSam, jordanAndRiley]);
    await subject.householdInvitesRepository.replace(inviteForSam, samsCode);
    await subject.householdInvitesRepository.replace(inviteForRiley, rileysCode);
    return subject;
  };

  const inEachRound = async (race: (subject: HouseholdInvitesSubject) => Promise<void>) => {
    for (let round = 0; round < ROUNDS_OF_EACH_RACE; round += 1) {
      await race(await withInvitesForSamAndRiley());
    }
  };

  describe(`HouseholdInvitesRepository: ${name}`, () => {
    it("finds an invite by its join code, and nothing by a code no invite has", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toEqual(inviteForSam);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
      expect(await householdInvitesRepository.findByJoinCode(newerCode)).toBeUndefined();
    });

    it("keeps one invite per Household: a new one ends the old one's code", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();
      const newer = { ...inviteForSam, expiresAt: new Date("2026-12-31T18:00:00.000Z") };

      await householdInvitesRepository.replace(newer, newerCode);

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, sam)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.findByJoinCode(newerCode)).toEqual(newer);
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("cancels a Household's invite once, leaving another Household's alone", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();

      expect(await householdInvitesRepository.cancel(alexAndSam.id)).toEqual(ok(undefined));
      expect(await householdInvitesRepository.cancel(alexAndSam.id)).toEqual(err("no-household-invite"));

      expect(await householdInvitesRepository.redeem(samsCode, sam)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });

    it("links the joiner to the invited Member, keeping the rest of the Household, and spends the code", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdsRepository.updateMembers(alexAndSam.id, [{ id: samId, email: "sam@example.com" }]);

      expect(await householdInvitesRepository.redeem(samsCode, sam)).toEqual(ok(undefined));

      expect(await householdsRepository.findByIdentity(sam)).toEqual({
        ...alexAndSam,
        members: [
          alexAndSam.members[0],
          { id: samId, name: "Sam", email: "sam@example.com", identity: sam },
        ],
      });
      expect(await householdsRepository.findById(jordanAndRiley.id)).toEqual(jordanAndRiley);
      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, stranger)).toEqual(err("join-code-not-valid"));
    });

    it("links the invited Member when another Member is unlinked too", async () => {
      const { householdsRepository, householdInvitesRepository } = await makeSubject([alexSamAndRobin]);
      const inviteForRobin = { ...inviteForSam, memberId: robinId };
      await householdInvitesRepository.replace(inviteForRobin, newerCode);

      await householdInvitesRepository.redeem(newerCode, stranger);

      expect((await householdsRepository.findById(alexSamAndRobin.id))?.members).toEqual([
        ...alexAndSam.members,
        { id: robinId, name: "Robin", identity: stranger },
      ]);
      expect(await householdInvitesRepository.replace(inviteForRobin, newerCode)).toEqual(err("member-already-linked"));
    });

    it("keeps no invite for a Member who is already linked, so no code can link over them", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();
      await householdInvitesRepository.redeem(samsCode, sam);

      expect(await householdInvitesRepository.replace(inviteForSam, newerCode)).toEqual(err("member-already-linked"));

      expect(await householdInvitesRepository.redeem(newerCode, stranger)).toEqual(err("join-code-not-valid"));
      expect((await householdsRepository.findByIdentity(sam))?.id).toBe(alexAndSam.id);
    });

    it("refuses an identity linked to any Household, leaving the code for the person it's meant for", async () => {
      const { householdInvitesRepository } = await withInvitesForSamAndRiley();

      expect(await householdInvitesRepository.redeem(rileysCode, alexIdentity)).toEqual(
        err("identity-already-linked"),
      );

      expect(await householdInvitesRepository.redeem(rileysCode, sam)).toEqual(ok(undefined));
    });

    it("lets one person in when several redeem the same code at once", async () => {
      await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
        const redeemed = await Promise.all(
          strangers.map((joiner) => householdInvitesRepository.redeem(samsCode, joiner)),
        );

        expect(errorsOf(redeemed)).toEqual(["join-code-not-valid", "join-code-not-valid", "join-code-not-valid"]);
        const winner = strangers[redeemed.findIndex((result) => result.ok)];
        const household = await householdsRepository.findById(alexAndSam.id);
        expect(household && linkedIdentities(household)).toEqual([alexIdentity, winner]);
      });
    });

    it("lets a person into one Household when they redeem two Households' codes at once", async () => {
      await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
        const redeemed = await Promise.all([
          householdInvitesRepository.redeem(samsCode, sam),
          householdInvitesRepository.redeem(rileysCode, sam),
        ]);

        expect(errorsOf(redeemed)).toEqual(["identity-already-linked"]);
        const joined = redeemed[0]?.ok ? alexAndSam : jordanAndRiley;
        expect((await householdsRepository.findByIdentity(sam))?.id).toBe(joined.id);
      });
    });

    it("either cancels or redeems an invite when both are tried at once, never both", async () => {
      await inEachRound(async ({ householdsRepository, householdInvitesRepository }) => {
        const [cancelled, redeemed] = await Promise.all([
          householdInvitesRepository.cancel(alexAndSam.id),
          householdInvitesRepository.redeem(samsCode, sam),
        ]);

        expect(cancelled.ok).toBe(!redeemed.ok);
        expect((await householdsRepository.findByIdentity(sam)) !== undefined).toBe(redeemed.ok);
      });
    });

    it("either replaces or redeems an invite when both are tried at once, never both", async () => {
      await inEachRound(async ({ householdInvitesRepository }) => {
        const [redeemed, replaced] = await Promise.all([
          householdInvitesRepository.redeem(samsCode, sam),
          householdInvitesRepository.replace(inviteForSam, newerCode),
        ]);

        expect(replaced.ok).toBe(!redeemed.ok);
        expect((await householdInvitesRepository.findByJoinCode(newerCode)) !== undefined).toBe(replaced.ok);
      });
    });

    it("forgets the invite of a deleted Household, and keeps no new one for it", async () => {
      const { householdsRepository, householdInvitesRepository } = await withInvitesForSamAndRiley();

      await householdsRepository.deleteHousehold(alexAndSam.id);

      expect(await householdInvitesRepository.findByJoinCode(samsCode)).toBeUndefined();
      expect(await householdInvitesRepository.redeem(samsCode, sam)).toEqual(err("join-code-not-valid"));
      expect(await householdInvitesRepository.replace(inviteForSam, newerCode)).toEqual(err("household-gone"));
      expect(await householdInvitesRepository.findByJoinCode(rileysCode)).toEqual(inviteForRiley);
    });
  });
};
