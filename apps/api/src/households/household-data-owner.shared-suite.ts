import { HouseholdId, MemberId, type JsonValue } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import type { Household, Member } from "./core";
import type { HouseholdDataOwner } from "./ports";

// A Member signed in on their own device: only they can keep something
// private to themselves.
export type LinkedMember = Member & { readonly identity: Identity };

type SubjectBase = {
  readonly owner: HouseholdDataOwner;
  // Has the module keep some data for the Household, through its own
  // operations, as a Member using Kin would.
  readonly keepDataFor: (household: Household) => Promise<void>;
  // Whether the module still keeps anything at all for the Household,
  // private entries included.
  readonly holdsDataFor: (household: Household) => Promise<boolean>;
};

// What a module's test hands the suite: its owner, wired the way its
// composition root wires it, and a way to give it data and look for it.
// Every owner says whether it keeps entries private to one Member, such as
// Private Topics; one that does is checked for keeping them out of other
// Members' exports, and for deleting them with the rest.
export type HouseholdDataOwnerSubject =
  | (SubjectBase & { readonly privateEntries: "none" })
  | (SubjectBase & {
      readonly privateEntries: "kept";
      // Has the module keep something only `author` can see, through its own
      // operations.
      readonly keepPrivateDataFor: (household: Household, author: LinkedMember) => Promise<void>;
    });

// Whether the module writes an export section, and if so, the section for a
// Household it keeps nothing for, such as [] for a list.
export type ExportSectionContract = { readonly empty: JsonValue } | "none";

const alex: Identity = { provider: "apple", subject: "apple-alex" };
const sam: Identity = { provider: "apple", subject: "apple-sam" };

const alexMember: LinkedMember = {
  id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  name: "Alex",
  identity: alex,
};
// Linked too, as with v2's partner invite, so each has their own view.
const samMember: LinkedMember = {
  id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  name: "Sam",
  identity: sam,
};

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [alexMember, samMember],
};

const jordanMember: LinkedMember = {
  id: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a"),
  name: "Jordan",
  identity: { provider: "apple", subject: "apple-jordan" },
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [jordanMember, { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" }],
};

// Has the subject keep data for the Household, plus, for an owner that keeps
// private entries, something private to `privateTo`.
const keepEverythingFor = async (
  subject: HouseholdDataOwnerSubject,
  household: Household,
  privateTo: LinkedMember,
) => {
  await subject.keepDataFor(household);
  if (subject.privateEntries === "kept") await subject.keepPrivateDataFor(household, privateTo);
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
    it("keeps nothing for a deleted Household, private entries included, and leaves other Households' data alone", async () => {
      const subject = await makeSubject();
      await keepEverythingFor(subject, alexAndSam, samMember);
      await keepEverythingFor(subject, jordanAndRiley, jordanMember);

      await subject.owner.deleteHouseholdData(alexAndSam);

      expect(await subject.holdsDataFor(alexAndSam)).toBe(false);
      expect(await subject.holdsDataFor(jordanAndRiley)).toBe(true);
    });

    // A Household's deletion is retried after a failure part-way.
    it("deletes again, and for a Household it keeps nothing for, without complaint", async () => {
      const subject = await makeSubject();
      await keepEverythingFor(subject, alexAndSam, samMember);

      await subject.owner.deleteHouseholdData(alexAndSam);
      await subject.owner.deleteHouseholdData(alexAndSam);
      await subject.owner.deleteHouseholdData(jordanAndRiley);

      expect(await subject.holdsDataFor(alexAndSam)).toBe(false);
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
        const subject = await makeSubject();
        // Alex's own private entries would be in Alex's export, if any were left.
        await keepEverythingFor(subject, alexAndSam, alexMember);

        await subject.owner.deleteHouseholdData(alexAndSam);

        expect(await exportFor(subject.owner, alexAndSam)).toEqual(exportSection.empty);
      });

      // A Member's export holds what they may see: their own private
      // entries, never another Member's. An owner that keeps none has
      // nothing to check, and the case is reported as skipped.
      it("leaves out entries private to another Member", async (context) => {
        const subject = await makeSubject();
        if (subject.privateEntries === "none") return context.skip();
        await subject.keepDataFor(alexAndSam);
        const shared = await exportFor(subject.owner, alexAndSam);

        await subject.keepPrivateDataFor(alexAndSam, samMember);

        expect(await exportFor(subject.owner, alexAndSam, alex)).toEqual(shared);
        expect(await exportFor(subject.owner, alexAndSam, sam)).not.toEqual(shared);
      });

      it("keeps the asking Member's own private entries in their export", async (context) => {
        const subject = await makeSubject();
        if (subject.privateEntries === "none") return context.skip();
        await subject.keepDataFor(alexAndSam);
        const shared = await exportFor(subject.owner, alexAndSam);

        await subject.keepPrivateDataFor(alexAndSam, alexMember);

        expect(await exportFor(subject.owner, alexAndSam, alex)).not.toEqual(shared);
        expect(await exportFor(subject.owner, alexAndSam, sam)).toEqual(shared);
      });
    }
  });
};
