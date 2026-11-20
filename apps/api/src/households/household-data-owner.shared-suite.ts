import { HouseholdId, MemberId, type JsonValue } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import type { Household, Member } from "./core";
import type { HouseholdDataOwner } from "./ports";

// What a module's test hands the suite: its owner, wired the way its
// composition root wires it, and a way to give it data and look for it.
export type HouseholdDataOwnerSubject = {
  readonly owner: HouseholdDataOwner;
  // Has the module keep some data for the Household, through its own
  // operations, as a Member using Kin would.
  readonly keepDataFor: (household: Household) => Promise<void>;
  // Whether the module still keeps anything at all for the Household.
  readonly holdsDataFor: (household: Household) => Promise<boolean>;
  // Has the module keep something only the author can see, such as a Private
  // Topic, through its own operations. Needed when the export contract says
  // the module keeps private entries.
  readonly keepPrivateDataFor?: (household: Household, author: Member) => Promise<void>;
};

// Whether the module writes an export section, and if so:
// - `empty`: the section for a Household it keeps nothing for, such as [] for
//   a list
// - `keepsPrivateEntries`: whether it keeps anything private to one Member,
//   such as Private Topics. Every owner with a section says so, and one that
//   does is checked for leaving them out of other Members' exports.
export type ExportSectionContract =
  | { readonly empty: JsonValue; readonly keepsPrivateEntries: boolean }
  | "none";

const alex: Identity = { provider: "apple", subject: "apple-alex" };
const sam: Identity = { provider: "apple", subject: "apple-sam" };

const alexMember: Member = {
  id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  name: "Alex",
  identity: alex,
};
// Linked too, as with v2's partner invite, so each has their own view.
const samMember: Member = {
  id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  name: "Sam",
  identity: sam,
};

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [alexMember, samMember],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    {
      id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
      name: "Jordan",
      identity: { provider: "apple", subject: "apple-jordan" },
    },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

// The contract every HouseholdDataOwner keeps, described once. Each module
// that plugs into Household deletion and export runs it against its own
// owner, over the fake and over the real adapter (see
// docs/software-architecture.md, section 6).
export const describeHouseholdDataOwner = (
  name: string,
  makeSubject: () => Promise<HouseholdDataOwnerSubject>,
  exportSection: ExportSectionContract,
) => {
  describe(`HouseholdDataOwner: ${name}`, () => {
    it("keeps nothing for a deleted Household, and leaves other Households' data alone", async () => {
      const { owner, keepDataFor, holdsDataFor } = await makeSubject();
      await keepDataFor(alexAndSam);
      await keepDataFor(jordanAndRiley);

      await owner.deleteHouseholdData(alexAndSam);

      expect(await holdsDataFor(alexAndSam)).toBe(false);
      expect(await holdsDataFor(jordanAndRiley)).toBe(true);
    });

    // A Household's deletion is retried after a failure part-way.
    it("deletes again, and for a Household it keeps nothing for, without complaint", async () => {
      const { owner, keepDataFor, holdsDataFor } = await makeSubject();
      await keepDataFor(alexAndSam);

      await owner.deleteHouseholdData(alexAndSam);
      await owner.deleteHouseholdData(alexAndSam);
      await owner.deleteHouseholdData(jordanAndRiley);

      expect(await holdsDataFor(alexAndSam)).toBe(false);
    });

    if (exportSection === "none") {
      it("writes no export section", async () => {
        const { owner } = await makeSubject();

        expect(owner.exportHouseholdData).toBeUndefined();
      });
    } else {
      // The section as a linked Member who asks sees it: Alex, unless named.
      const exportFor = async (
        owner: HouseholdDataOwner,
        household: Household,
        viewer: Identity = alex,
      ) => {
        if (!owner.exportHouseholdData) throw new Error(`${name} writes no export section`);
        return owner.exportHouseholdData(household, viewer);
      };

      it("exports what it keeps, and only for that Household", async () => {
        const { owner, keepDataFor } = await makeSubject();
        await keepDataFor(alexAndSam);

        expect(await exportFor(owner, alexAndSam)).not.toEqual(exportSection.empty);
        expect(await exportFor(owner, jordanAndRiley)).toEqual(exportSection.empty);
      });

      it("exports an empty section for a Household once it's deleted", async () => {
        const { owner, keepDataFor } = await makeSubject();
        await keepDataFor(alexAndSam);

        await owner.deleteHouseholdData(alexAndSam);

        expect(await exportFor(owner, alexAndSam)).toEqual(exportSection.empty);
      });

      if (exportSection.keepsPrivateEntries) {
        // A Member's export holds what they may see: their own private
        // entries, never another Member's.
        it("leaves out entries private to another Member", async () => {
          const { owner, keepDataFor, keepPrivateDataFor } = await makeSubject();
          if (!keepPrivateDataFor) {
            throw new Error(`${name} keeps private entries, so its subject needs keepPrivateDataFor`);
          }
          await keepDataFor(alexAndSam);
          const shared = await exportFor(owner, alexAndSam);

          await keepPrivateDataFor(alexAndSam, samMember);

          expect(await exportFor(owner, alexAndSam, alex)).toEqual(shared);
          expect(await exportFor(owner, alexAndSam, sam)).not.toEqual(shared);
        });

        it("keeps the asking Member's own private entries in their export", async () => {
          const { owner, keepDataFor, keepPrivateDataFor } = await makeSubject();
          if (!keepPrivateDataFor) {
            throw new Error(`${name} keeps private entries, so its subject needs keepPrivateDataFor`);
          }
          await keepDataFor(alexAndSam);
          const shared = await exportFor(owner, alexAndSam);

          await keepPrivateDataFor(alexAndSam, alexMember);

          expect(await exportFor(owner, alexAndSam, alex)).not.toEqual(shared);
          expect(await exportFor(owner, alexAndSam, sam)).toEqual(shared);
        });
      }
    }
  });
};
