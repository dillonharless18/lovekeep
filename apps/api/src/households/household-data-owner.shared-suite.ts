import { HouseholdId, MemberId, type JsonValue } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import type { Household } from "./core";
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
};

// Whether the module writes an export section, and if so, the section for a
// Household it keeps nothing for, such as [] for a list.
export type ExportSectionContract = { readonly empty: JsonValue } | "none";

const alex: Identity = { provider: "apple", subject: "apple-alex" };

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", identity: alex },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" },
  ],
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
      // The section as Alex, the linked Member who asks, sees it.
      const exportFor = async (owner: HouseholdDataOwner, household: Household) => {
        if (!owner.exportHouseholdData) throw new Error(`${name} writes no export section`);
        return owner.exportHouseholdData(household, alex);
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
    }
  });
};
