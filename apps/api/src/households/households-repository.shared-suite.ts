import { err, HouseholdId, MemberId, ok } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "./core";
import type { HouseholdsRepository } from "./ports";

const alexAndSamId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const alexAndRobinId = HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d");
const secondAlexId = MemberId.parse("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e");
const robinId = MemberId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f");
const jordanAndRileyId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");
const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");
const rileyId = MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b");
const morganId = MemberId.parse("0f6c7b8a-9d0e-4f1a-8b2c-4d5e6f7a8b9c");

const alex = { provider: "apple", subject: "apple-alex" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const mallory = { provider: "apple", subject: "apple-mallory" } as const;
const googleIdentityWithAlexsAppleSubject = { provider: "google", subject: "apple-alex" } as const;

export const describeHouseholdsRepository = (
  name: string,
  makeRepository: () => Promise<HouseholdsRepository>,
  hooksOfAStoreThatCanHoldFewerThanTwoMembers: {
    readonly leaveOnlyTheFirstMember?: (householdId: HouseholdId) => Promise<void>;
  } = {},
) => {
  describe(`HouseholdsRepository: ${name}`, () => {
    const alexAndSam: Household = {
      id: alexAndSamId,
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: alexId, name: "Alex", identity: alex },
        { id: samId, name: "Sam", email: "sam@example.com" },
      ],
    };

    const jordanAndRiley: Household = {
      id: jordanAndRileyId,
      language: "en",
      timeZone: "Europe/London",
      members: [
        { id: jordanId, name: "Jordan", identity: jordan },
        { id: rileyId, name: "Riley" },
      ],
    };

    it("finds a created Household by a linked Member's identity", async () => {
      const repository = await makeRepository();
      expect(await repository.create(alexAndSam)).toEqual({ ok: true, value: undefined });

      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("keeps each Household's own time zone", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      expect((await repository.findByIdentity(alex))?.timeZone).toBe("America/New_York");
      expect((await repository.findByIdentity(jordan))?.timeZone).toBe("Europe/London");
    });

    it("changes one Household's time zone, leaving the rest of it and other Households alone", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      await repository.setTimeZone(alexAndSam.id, "Asia/Tokyo");

      expect(await repository.findByIdentity(alex)).toEqual({ ...alexAndSam, timeZone: "Asia/Tokyo" });
      expect(await repository.findByIdentity(jordan)).toEqual(jordanAndRiley);
    });

    it("finds a Household by its id, and nothing for an id no Household has", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      expect(await repository.findById(jordanAndRileyId)).toEqual(jordanAndRiley);
      expect(await repository.findById(alexAndRobinId)).toBeUndefined();
    });

    it("names which of the given Households exist, in the order given", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      expect(await repository.existingHouseholdIds([jordanAndRileyId, alexAndRobinId, alexAndSamId])).toEqual([
        jordanAndRileyId,
        alexAndSamId,
      ]);
      expect(await repository.existingHouseholdIds([])).toEqual([]);
    });

    it.runIf(hooksOfAStoreThatCanHoldFewerThanTwoMembers.leaveOnlyTheFirstMember !== undefined)(
      "still names a stored Household left with fewer than two Members as existing",
      async () => {
        const repository = await makeRepository();
        await repository.create(alexAndSam);

        await hooksOfAStoreThatCanHoldFewerThanTwoMembers.leaveOnlyTheFirstMember?.(alexAndSamId);

        expect(await repository.existingHouseholdIds([alexAndSamId])).toEqual([alexAndSamId]);
      },
    );

    it("finds nothing for an identity no Member has", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);

      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-someone-else" }),
      ).toBeUndefined();
    });

    it("tells a Google identity apart from an Apple identity with the same subject", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const alexAndRobin: Household = {
        id: alexAndRobinId,
        language: "en",
        timeZone: "America/New_York",
        members: [
          { id: secondAlexId, name: "Alex", identity: googleIdentityWithAlexsAppleSubject },
          { id: robinId, name: "Robin" },
        ],
      };

      expect(await repository.create(alexAndRobin)).toEqual({ ok: true, value: undefined });
      expect(await repository.findByIdentity(googleIdentityWithAlexsAppleSubject)).toEqual(alexAndRobin);
      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("refuses to create a second Household for an identity already linked", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const alexAndRobin: Household = {
        id: alexAndRobinId,
        language: "en",
        timeZone: "America/New_York",
        members: [
          { id: secondAlexId, name: "Alex", identity: alex },
          { id: robinId, name: "Robin" },
        ],
      };

      expect(await repository.create(alexAndRobin)).toEqual({
        ok: false,
        error: "identity-already-linked",
      });
      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("refuses a Household whose Members share an identity, storing nothing", async () => {
      const repository = await makeRepository();
      const twoMallories: Household = {
        ...jordanAndRiley,
        members: [
          { id: jordanId, name: "Jordan", identity: mallory },
          { id: rileyId, name: "Riley", identity: mallory },
        ],
      };

      expect(await repository.create(twoMallories)).toEqual({
        ok: false,
        error: "identity-already-linked",
      });
      expect(await repository.findByIdentity(mallory)).toBeUndefined();
    });

    it("keeps a Household of three, with its Members in order", async () => {
      const repository = await makeRepository();
      const threeOfUs: Household = {
        ...jordanAndRiley,
        members: [...jordanAndRiley.members, { id: morganId, name: "Morgan" }],
      };
      await repository.create(threeOfUs);

      await repository.updateMembers(threeOfUs, [{ id: morganId, name: "Morgana" }]);

      expect(await repository.findByIdentity(jordan)).toEqual({
        ...threeOfUs,
        members: [...jordanAndRiley.members, { id: morganId, name: "Morgana" }],
      });
    });

    it("updates only the Members and values it names, leaving the rest as stored", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);

      await repository.updateMembers(alexAndSam, [{ id: alexId, name: "Alexandra" }]);
      await repository.updateMembers(alexAndSam, [{ id: samId, email: null }]);

      expect(await repository.findByIdentity(alex)).toEqual({
        ...alexAndSam,
        members: [
          { id: alexId, name: "Alexandra", identity: alex },
          { id: samId, name: "Sam" },
        ],
      });
    });

    it("keeps an earlier change to a value a later update doesn't name", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);

      await repository.updateMembers(alexAndSam, [{ id: samId, email: "samuel@example.com" }]);
      await repository.updateMembers(alexAndSam, [{ id: samId, name: "Samuel" }]);

      const loaded = await repository.findByIdentity(alex);
      expect(loaded?.members[1]).toEqual({ id: samId, name: "Samuel", email: "samuel@example.com" });
    });

    it("keeps the stored email of a Member linked, or unlinked, since the caller loaded the Household", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const [linkedAlex, unlinkedSam] = alexAndSam.members;
      const beforeAlexLinked: Household = { ...alexAndSam, members: [{ id: alexId, name: "Alex" }, unlinkedSam] };
      const beforeSamLeft: Household = { ...alexAndSam, members: [linkedAlex, { ...unlinkedSam, identity: mallory }] };

      await repository.updateMembers(beforeAlexLinked, [{ id: alexId, name: "Alexandra", email: "typo@example.com" }]);
      await repository.updateMembers(beforeSamLeft, [{ id: samId, name: "Samuel", email: "leaver@example.com" }]);

      expect((await repository.findByIdentity(alex))?.members).toEqual([
        { ...linkedAlex, name: "Alexandra" },
        { ...unlinkedSam, name: "Samuel" },
      ]);
    });

    it("sets one Member's Love languages in order, replaces them, and clears them", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);
      const [storedAlex, storedSam] = alexAndSam.members;

      expect(await repository.setLoveLanguages(alexAndSam, alex, samId, ["quality-time", "acts-of-service"])).toEqual(ok(undefined));
      expect((await repository.findByIdentity(alex))?.members).toEqual([
        storedAlex,
        { ...storedSam, loveLanguages: ["quality-time", "acts-of-service"] },
      ]);

      await repository.setLoveLanguages(alexAndSam, alex, samId, ["physical-touch"]);
      expect((await repository.findByIdentity(alex))?.members[1]).toEqual({ ...storedSam, loveLanguages: ["physical-touch"] });

      await repository.setLoveLanguages(alexAndSam, alex, samId, []);
      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
      expect(await repository.findByIdentity(jordan)).toEqual(jordanAndRiley);
    });

    it("keeps the Love languages a Household is created with, through an edit of the same Member", async () => {
      const repository = await makeRepository();
      const [storedAlex, storedSam] = alexAndSam.members;
      const chosen: Household = { ...alexAndSam, members: [{ ...storedAlex, loveLanguages: ["receiving-gifts"] }, storedSam] };
      await repository.create(chosen);

      await repository.updateMembers(chosen, [{ id: alexId, name: "Alexandra" }]);

      expect((await repository.findByIdentity(alex))?.members[0]).toEqual({
        ...storedAlex,
        name: "Alexandra",
        loveLanguages: ["receiving-gifts"],
      });
    });

    it("refuses Love languages for a Member linked, or unlinked, since the caller loaded the Household", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const [linkedAlex, unlinkedSam] = alexAndSam.members;
      const beforeAlexLinked: Household = { ...alexAndSam, members: [{ id: alexId, name: "Alex" }, unlinkedSam] };
      const beforeSamLeft: Household = { ...alexAndSam, members: [linkedAlex, { ...unlinkedSam, identity: mallory }] };

      expect(await repository.setLoveLanguages(beforeAlexLinked, alex, alexId, ["quality-time"])).toEqual(err("household-changed"));
      expect(await repository.setLoveLanguages(beforeSamLeft, alex, samId, ["quality-time"])).toEqual(err("household-changed"));

      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("refuses Love languages from anyone not linked to a Member of that Household by then", async () => {
      const repository = await makeRepository();
      const threeOfUs: Household = { ...alexAndSam, members: [...alexAndSam.members, { id: morganId, name: "Morgan" }] };
      await repository.create(threeOfUs);
      await repository.create(jordanAndRiley);

      for (const caller of [mallory, jordan, googleIdentityWithAlexsAppleSubject]) {
        expect(await repository.setLoveLanguages(threeOfUs, caller, morganId, ["quality-time"])).toEqual(err("household-changed"));
      }

      expect(await repository.findByIdentity(alex)).toEqual(threeOfUs);
    });

    it("refuses Love languages for a deleted Household, and for another Household's Member", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);

      expect(await repository.setLoveLanguages(jordanAndRiley, jordan, rileyId, ["quality-time"])).toEqual(err("household-changed"));
      expect(await repository.setLoveLanguages({ ...alexAndSam, id: jordanAndRileyId }, alex, samId, ["quality-time"])).toEqual(
        err("household-changed"),
      );

      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("deletes a Household and its Members, leaving other Households alone", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      await repository.deleteHousehold(alexAndSamId);

      expect(await repository.findByIdentity(alex)).toBeUndefined();
      expect(await repository.findByIdentity(jordan)).toEqual(jordanAndRiley);
    });

    it("frees a deleted Household's identities for a new Household", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.deleteHousehold(alexAndSamId);
      const alexAndSamAgain: Household = { ...alexAndSam, id: alexAndRobinId };

      expect(await repository.create(alexAndSamAgain)).toEqual({ ok: true, value: undefined });
      expect(await repository.findByIdentity(alex)).toEqual(alexAndSamAgain);
    });

    it("deletes the Members' Love languages with the Household", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.setLoveLanguages(alexAndSam, alex, samId, ["quality-time", "acts-of-service"]);

      await repository.deleteHousehold(alexAndSamId);

      await repository.create(alexAndSam);
      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
    });

    it("deletes a Household that's already gone without complaint", async () => {
      const repository = await makeRepository();
      await repository.create(jordanAndRiley);

      await repository.deleteHousehold(alexAndSamId);

      expect(await repository.findByIdentity(jordan)).toEqual(jordanAndRiley);
    });

    it("never touches another Household's Member", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      await repository.create(jordanAndRiley);

      await repository.updateMembers(jordanAndRiley, [
        { id: samId, name: "Samuel", email: "mallory@example.com" },
      ]);

      expect(await repository.findByIdentity(alex)).toEqual(alexAndSam);
      expect(await repository.findByIdentity(jordan)).toEqual(jordanAndRiley);
    });
  });
};
