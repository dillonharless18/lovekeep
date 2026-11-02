import { HouseholdId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "./core";
import type { HouseholdsRepository } from "./ports";

// The single description of how any HouseholdsRepository behaves. Runs against
// the in-memory fake (fast suite) and the Postgres adapter (integration suite).
export const describeHouseholdsRepository = (
  name: string,
  makeRepository: () => Promise<HouseholdsRepository>,
) => {
  describe(`HouseholdsRepository: ${name}`, () => {
    const alexAndSam: Household = {
      id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      language: "en",
      members: [
        {
          id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
          name: "Alex",
          identity: { provider: "apple", subject: "apple-alex" },
        },
        {
          id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
          name: "Sam",
          email: "sam@example.com",
        },
      ],
    };

    it("finds a created Household by a linked Member's identity", async () => {
      const repository = await makeRepository();
      expect(await repository.create(alexAndSam)).toEqual({ ok: true, value: undefined });

      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-alex" }),
      ).toEqual(alexAndSam);
    });

    it("finds nothing for an identity no Member has", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);

      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-someone-else" }),
      ).toBeUndefined();
    });

    it("refuses to create a second Household for an identity already linked", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const secondHousehold: Household = {
        id: HouseholdId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f"),
        language: "en",
        members: [
          {
            id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
            name: "Alex",
            identity: { provider: "apple", subject: "apple-alex" },
          },
          { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Robin" },
        ],
      };

      expect(await repository.create(secondHousehold)).toEqual({
        ok: false,
        error: "identity-already-linked",
      });
      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-alex" }),
      ).toEqual(alexAndSam);
    });

    it("keeps a Household of three, with its Members in order", async () => {
      const repository = await makeRepository();
      const alex = { id: MemberId.parse("0f6c7b8a-9d0e-4f1a-8b2c-4d5e6f7a8b9c"), name: "Alex" };
      const threeOfUs: Household = {
        id: HouseholdId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f"),
        language: "en",
        members: [
          { id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"), name: "Sam" },
          {
            id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"),
            name: "Robin",
            identity: { provider: "apple", subject: "apple-robin" },
          },
          alex,
        ],
      };
      await repository.create(threeOfUs);

      const [sam, robin] = threeOfUs.members;
      const renamed: Household = {
        ...threeOfUs,
        members: [sam, robin, { ...alex, name: "Alexis" }],
      };
      await repository.save(renamed);

      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-robin" }),
      ).toEqual(renamed);
    });

    it("saving an edited Household replaces what was stored", async () => {
      const repository = await makeRepository();
      await repository.create(alexAndSam);
      const edited: Household = {
        ...alexAndSam,
        members: [
          { ...alexAndSam.members[0], name: "Alexandra" },
          { id: alexAndSam.members[1].id, name: "Sam" },
        ],
      };

      await repository.save(edited);

      expect(
        await repository.findByIdentity({ provider: "apple", subject: "apple-alex" }),
      ).toEqual(edited);
    });
  });
};
