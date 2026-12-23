import { ActionItemId, HouseholdId, MAX_ANALYSIS_ITEM_LENGTH, MemberId, type HouseholdView } from "@kin/shared";
import {
  actionItemAdded,
  actionItemFrom,
  actionsFor,
  afterActionItemCallFailed,
  afterActionItemsLoadFailed,
  asOpen,
  atTheTopUnlessChangeShown,
  changeShown,
  dueShown,
  formToEdit,
  groupedByOwner,
  isOwnedBy,
  offersOwnerChoice,
  withOwner,
  type ListedActionItem,
} from "./core";

const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: true };
const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: false, you: false };
const household: HouseholdView = {
  id: HouseholdId.parse("7c3f4e5d-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [sam, alex],
};

const listed = (n: number, item: Partial<ListedActionItem>): ListedActionItem => ({
  id: ActionItemId.parse(`1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f${n}`),
  text: `Task ${n}`,
  owner: { kind: "member", memberId: alex.id },
  dueOn: null,
  addedByHand: true,
  done: false,
  ...item,
});

describe("actionItemFrom", () => {
  const form = { text: " Call the insurer ", owner: sam.id, dueOn: " 2026-12-01 " };

  it("reads the text, the owner and the due date, which may be left out", () => {
    const callTheInsurer = { text: "Call the insurer", owner: sam.id, dueOn: "2026-12-01" };

    expect(actionItemFrom(form)).toEqual({ ok: true, value: callTheInsurer });
    expect(actionItemFrom({ ...form, dueOn: "  " })).toEqual({ ok: true, value: { ...callTheInsurer, dueOn: null } });
  });

  it.each([
    [{ text: "  " }, "actionItems.textRequired"],
    [{ text: "a".repeat(MAX_ANALYSIS_ITEM_LENGTH + 1) }, "actionItems.textTooLong"],
    [{ text: "Call \u202Ererusni" }, "actionItems.textInvalid"],
    [{ dueOn: "next week" }, "actionItems.dueInvalid"],
    [{ dueOn: "2026-02-30" }, "actionItems.dueInvalid"],
    [{ dueOn: "0026-12-24" }, "actionItems.dueInvalid"],
    [{ text: "", dueOn: "next week" }, "actionItems.textRequired"],
  ])("refuses %o", (change, problem) => {
    expect(actionItemFrom({ ...form, ...change })).toEqual({ ok: false, error: problem });
  });
});

describe("groupedByOwner", () => {
  it("shows every Member, you first, even with nothing to do", () => {
    expect(groupedByOwner([], household)).toEqual([
      { owner: alex, openCount: 0, actionItems: [] },
      { owner: sam, openCount: 0, actionItems: [] },
    ]);
  });

  it("puts each ActionItem under its owner, the soonest due first and those with no due date last", () => {
    const undated = listed(1, {});
    const later = listed(2, { dueOn: "2027-01-05" });
    const sooner = listed(3, { dueOn: "2026-12-12" });
    const sams = listed(4, { owner: { kind: "member", memberId: sam.id } });

    const groups = groupedByOwner([undated, later, sams, sooner], household);

    expect(groups.map(({ actionItems }) => actionItems)).toEqual([[sooner, later, undated], [sams]]);
  });

  it("gathers those with a speaker, no owner or an unknown Member in one last group, never one per speaker label", () => {
    const speakers = listed(1, { owner: { kind: "speaker", speaker: "Speaker 2" } });
    const sameLabelElsewhere = listed(4, { owner: { kind: "speaker", speaker: "Speaker 2" } });
    const noOnes = listed(2, { owner: null });
    const strangers = listed(3, {
      owner: { kind: "member", memberId: MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a") },
    });

    expect(groupedByOwner([speakers, noOnes, strangers, sameLabelElsewhere], household).at(-1)).toEqual({
      owner: undefined,
      openCount: 4,
      actionItems: [speakers, noOnes, strangers, sameLabelElsewhere],
    });
  });

  it("keeps one just marked done in its place, out of the count", () => {
    const done = listed(1, { done: true });
    const open = listed(2, {});

    expect(groupedByOwner([done, open], household)[0]).toEqual({ owner: alex, openCount: 1, actionItems: [done, open] });
  });
});

describe("asOpen", () => {
  it("lists what the API sends as not done", () => {
    const { done, ...sent } = listed(1, {});

    expect(asOpen(sent)).toEqual({ ...sent, done: false });
  });
});

describe("actionsFor", () => {
  it("offers to edit and delete one added by hand, and only to undo or delete it once it's done", () => {
    expect(actionsFor(listed(1, {}))).toEqual(["edit", "delete"]);
    expect(actionsFor(listed(1, { done: true }))).toEqual(["undo", "delete"]);
  });

  it("offers to edit only what the form can start from", () => {
    expect(actionsFor(listed(1, { owner: null }))).toEqual(["delete"]);
  });

  it("never offers to edit or delete a Meeting's", () => {
    expect(actionsFor(listed(1, { addedByHand: false }))).toEqual([]);
    expect(actionsFor(listed(1, { addedByHand: false, done: true }))).toEqual(["undo"]);
  });
});

describe("the owner choice", () => {
  const speakers = listed(1, { addedByHand: false, owner: { kind: "speaker", speaker: "Speaker 2" } });

  it("is offered on a Meeting's open ActionItem, whoever owns it, and never on one added by hand", () => {
    expect(offersOwnerChoice(speakers)).toBe(true);
    expect(offersOwnerChoice(withOwner(speakers, sam.id))).toBe(true);
    expect(offersOwnerChoice({ ...speakers, done: true })).toBe(false);
    expect(offersOwnerChoice(listed(1, {}))).toBe(false);
  });

  it("gives the ActionItem to the Member chosen, in place of the speaker label", () => {
    const sams = withOwner(speakers, sam.id);

    expect(sams).toEqual({ ...speakers, owner: { kind: "member", memberId: sam.id } });
    expect([isOwnedBy(speakers, sam.id), isOwnedBy(sams, sam.id), isOwnedBy(sams, alex.id)]).toEqual([false, true, false]);
  });
});

describe("formToEdit", () => {
  it("starts from the text, owner and due date it has", () => {
    const forSam = { owner: { kind: "member", memberId: sam.id } } as const;

    expect(formToEdit(listed(1, { ...forSam, dueOn: "2026-12-12" }))).toEqual({ text: "Task 1", owner: sam.id, dueOn: "2026-12-12" });
    expect(formToEdit(listed(1, forSam))).toEqual({ text: "Task 1", owner: sam.id, dueOn: "" });
  });

  it("has nothing to start from for a Meeting's", () => {
    expect(formToEdit(listed(1, { addedByHand: false }))).toBeUndefined();
  });
});

describe("changeShown", () => {
  const item = listed(1, {});
  const editing = { id: item.id, kind: "edit" } as const;
  const deleting = { id: item.id, kind: "delete" } as const;

  it("shows the change while its ActionItem is listed and still offers it", () => {
    expect(changeShown([item, listed(2, {})], editing)).toEqual(editing);
    expect(changeShown([{ ...item, done: true }], deleting)).toEqual(deleting);
  });

  it("shows none once the ActionItem is gone, is a Meeting's or no longer offers it", () => {
    expect(changeShown([listed(2, {})], editing)).toBeUndefined();
    expect(changeShown(undefined, editing)).toBeUndefined();
    expect(changeShown([{ ...item, addedByHand: false }], editing)).toBeUndefined();
    expect(changeShown([{ ...item, addedByHand: false }], deleting)).toBeUndefined();
    expect(changeShown([{ ...item, done: true }], editing)).toBeUndefined();
  });

  it("shows none when none is open", () => {
    expect(changeShown([item], undefined)).toBeUndefined();
  });
});

describe("atTheTopUnlessChangeShown", () => {
  const editing = { id: listed(1, {}).id, kind: "edit" } as const;
  const beside = { atTheTop: undefined, besideTheQuestion: "actionItems.fromAMeeting" } as const;
  const top = { atTheTop: "actionItems.fromAMeeting", besideTheQuestion: undefined } as const;

  it("keeps a failure where it is, beside its change or at the top, while a change shows", () => {
    expect(atTheTopUnlessChangeShown(editing, beside)).toEqual(beside);
    expect(atTheTopUnlessChangeShown(editing, top)).toEqual(top);
  });

  it("shows a failure at the top once no change shows, wherever it was", () => {
    expect(atTheTopUnlessChangeShown(undefined, beside)).toEqual(top);
    expect(atTheTopUnlessChangeShown(undefined, top)).toEqual(top);
  });
});

describe("dueShown", () => {
  it("names the weekday this year, the year in any other, and nothing without a due date", () => {
    expect(dueShown({ dueOn: "2026-12-11" }, "2026-11-21", "en")).toBe("Friday, December 11");
    expect(dueShown({ dueOn: "2027-01-05" }, "2026-11-21", "en")).toBe("Tuesday, January 5, 2027");
    expect(dueShown({ dueOn: null }, "2026-11-21", "en")).toBeUndefined();
  });
});

describe("after a failure", () => {
  it("offers to load again when Kin can't be reached, and otherwise checks the session", () => {
    expect(afterActionItemsLoadFailed("unreachable")).toEqual({ kind: "load-failed" });
    expect(afterActionItemsLoadFailed("signed-out")).toEqual({ kind: "check-session" });
    expect(afterActionItemsLoadFailed("household-not-set-up")).toEqual({ kind: "check-session" });
  });

  it.each([
    ["unreachable", { kind: "stay", problem: "common.unreachable" }],
    ["too-many-action-items-added-by-hand", { kind: "stay", problem: "actionItems.tooMany" }],
    ["action-item-not-found", { kind: "reload", problem: "actionItems.gone" }],
    ["action-item-from-a-meeting", { kind: "reload", problem: "actionItems.fromAMeeting" }],
    ["action-item-added-by-hand", { kind: "reload", problem: "actionItems.addedByHand" }],
    ["member-not-in-household", { kind: "check-session" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("%s leads to %o", (error, decision) => {
    expect(afterActionItemCallFailed(error)).toEqual(decision);
  });
});

describe("actionItemAdded", () => {
  it("names what was added and whose list it went to", () => {
    expect(actionItemAdded({ text: "Book the cabin", owner: sam.id, dueOn: null }, household)).toEqual({
      text: "Book the cabin",
      ownerName: "Sam",
    });
  });

  it("says nothing before anything is added, or for an owner no longer in the Household", () => {
    const alexAlone = { ...household, members: [alex] };

    expect(actionItemAdded(undefined, household)).toBeUndefined();
    expect(actionItemAdded({ text: "Book the cabin", owner: sam.id, dueOn: null }, alexAlone)).toBeUndefined();
  });
});
