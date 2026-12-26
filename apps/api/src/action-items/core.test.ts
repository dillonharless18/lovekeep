import {
  ActionItemId,
  MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
  MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
  MeetingId,
} from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { bookTheCabin, callTheInsurer } from "../testing/action-items";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import {
  addActionItem,
  afterActionItemFound,
  afterActionItemReplaced,
  chooseActionItemOwner,
  editActionItem,
  heldActionItem,
  removeActionItem,
  toActionItemList,
  toActionItemsExport,
} from "./core";

const now = new Date("2026-11-21T09:30:00.000Z");
const addedWithTheCabin = {
  ...callTheInsurer,
  id: ActionItemId.parse("4e000000-0000-4000-8000-000000000000"),
  addedAt: bookTheCabin.addedAt,
};
const outOfOrder = [callTheInsurer, bookTheCabin, addedWithTheCabin];
const inOrder = [addedWithTheCabin.id, bookTheCabin.id, callTheInsurer.id];
const newId = ActionItemId.parse("5f000000-0000-4000-8000-000000000001");
const { actionItems: fromAMeeting } = summaryFixture(
  { householdId: alexAndSam.id, id: firstMeetingId },
  "2026-11-20T18:00:00.000Z",
  1,
);
const aMeeting = {
  meetingId: firstMeetingId,
  startedAt: new Date("2026-11-20T17:00:00.000Z"),
  actionItems: fromAMeeting,
};

describe("toActionItemList", () => {
  it("lists the Meetings' ActionItems, then those added by hand, each with its owner and which kind it is", () => {
    const list = toActionItemList({ fromMeetings: [aMeeting], addedByHand: [bookTheCabin, callTheInsurer], completions: [], chosenOwners: [] });

    expect(list.actionItems).toEqual([
      ...fromAMeeting.map((actionItem) => ({ ...actionItem, addedByHand: false })),
      {
        id: bookTheCabin.id,
        text: "Book the cabin",
        owner: { kind: "member", memberId: alexId },
        dueOn: "2026-12-12",
        addedByHand: true,
      },
      {
        id: callTheInsurer.id,
        text: "Call the insurer",
        owner: { kind: "member", memberId: samId },
        dueOn: null,
        addedByHand: true,
      },
    ]);
  });

  it("lists the oldest Meeting's first, then by Meeting id", () => {
    const meetingWith = (idEnd: number, startedAt: string) => ({
      meetingId: MeetingId.parse(`7a000000-0000-4000-8000-00000000000${idEnd}`),
      startedAt: new Date(startedAt),
      actionItems: [{ ...bookTheCabin, owner: null, id: ActionItemId.parse(`2c000000-0000-4000-8000-00000000000${idEnd}`) }],
    });
    const newest = meetingWith(1, "2026-11-20T17:00:00.000Z");
    const startedTogether = [meetingWith(3, "2026-11-13T17:00:00.000Z"), meetingWith(2, "2026-11-13T17:00:00.000Z")];

    const list = toActionItemList({ fromMeetings: [newest, ...startedTogether], addedByHand: [], completions: [], chosenOwners: [] });

    expect(list.actionItems.map(({ id }) => id.at(-1))).toEqual(["2", "3", "1"]);
  });

  it("lists those added by hand in the order they were added, then by id", () => {
    expect(toActionItemList({ fromMeetings: [], addedByHand: outOfOrder, completions: [], chosenOwners: [] }).actionItems.map(({ id }) => id)).toEqual(inOrder);
  });

  it("lists those added by hand when the Household has had no Meeting", () => {
    const list = toActionItemList({ fromMeetings: [], addedByHand: [callTheInsurer], completions: [], chosenOwners: [] });

    expect(list.actionItems.map(({ text }) => text)).toEqual(["Call the insurer"]);
  });

  it("passes over a chosen owner that matches none of the Meetings' ActionItems", () => {
    const held = { fromMeetings: [aMeeting], addedByHand: [callTheInsurer], completions: [] };
    const strays = [newId, callTheInsurer.id].map((id) => ({ id, memberId: alexId }));

    expect(toActionItemList({ ...held, chosenOwners: strays })).toEqual(toActionItemList({ ...held, chosenOwners: [] }));
  });

  it("leaves out those that are done, wherever they came from", () => {
    const [fromTheMeeting, stillOpen] = fromAMeeting;
    if (!fromTheMeeting || !stillOpen) throw new Error("The Meeting has two ActionItems");
    const completions = [fromTheMeeting, bookTheCabin].map(({ id }) => ({ id, doneAt: now }));

    const list = toActionItemList({ fromMeetings: [aMeeting], addedByHand: [bookTheCabin, callTheInsurer], completions, chosenOwners: [] });

    expect(list.actionItems.map(({ id }) => id)).toEqual([stillOpen.id, callTheInsurer.id]);
  });
});

describe("addActionItem", () => {
  const renewPassports = { text: "Renew the passports", owner: samId, dueOn: "2027-01-15" };
  const adding = { household: alexAndSam, addedByHand: [], completions: [], id: newId, now, actionItem: renewPassports };

  it("gives any Member of the Household the task, whether or not they're linked", () => {
    expect(addActionItem(adding)).toEqual({
      ok: true,
      value: {
        actionItem: { id: newId, ...renewPassports, addedAt: now },
        openAddedByHandAtMost: MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
        addedByHandAtMost: MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
      },
    });
  });

  it("refuses an owner outside the Household", () => {
    expect(addActionItem({ ...adding, actionItem: { ...renewPassports, owner: jordanId } })).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
  });

  it("refuses one more open ActionItem than the list holds, not counting those done", () => {
    const full = Array.from({ length: MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND }, () => bookTheCabin);

    expect(addActionItem({ ...adding, addedByHand: full.slice(1) }).ok).toBe(true);
    expect(addActionItem({ ...adding, addedByHand: full })).toEqual({ ok: false, error: "too-many-action-items-added-by-hand" });
    const completions = [{ id: bookTheCabin.id, doneAt: now }];
    expect(addActionItem({ ...adding, addedByHand: full, completions }).ok).toBe(true);
  });

  it("refuses another once the Household stores as many as it may, even with every one done", () => {
    const stored = Array.from({ length: MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND }, () => bookTheCabin);
    const allDone = { ...adding, completions: [{ id: bookTheCabin.id, doneAt: now }] };

    expect(addActionItem({ ...allDone, addedByHand: stored.slice(1) }).ok).toBe(true);
    expect(addActionItem({ ...allDone, addedByHand: stored })).toEqual({
      ok: false,
      error: "too-many-action-items-added-by-hand",
    });
  });
});

describe("heldActionItem", () => {
  it("finds one from a Meeting or added by hand, saying which, and no other", () => {
    const held = { fromMeetings: [aMeeting], addedByHand: [bookTheCabin] };

    for (const { id } of fromAMeeting) {
      expect(heldActionItem(held, id)).toEqual({ ok: true, value: { id, kind: "from-a-meeting" } });
    }
    expect(heldActionItem(held, bookTheCabin.id)).toEqual({ ok: true, value: { id: bookTheCabin.id, kind: "added-by-hand" } });
    expect(heldActionItem(held, callTheInsurer.id)).toEqual({ ok: false, error: "action-item-not-found" });
  });
});

describe("editActionItem", () => {
  const bookTheLodge = { text: "Book the lodge", owner: samId, dueOn: null };
  const editing = {
    household: alexAndSam,
    fromMeetings: [aMeeting],
    addedByHand: [callTheInsurer, bookTheCabin],
    id: bookTheCabin.id,
    replacement: bookTheLodge,
  };

  it("replaces the text, owner and due date, keeping the id and when it was added", () => {
    expect(editActionItem(editing)).toEqual({
      ok: true,
      value: { ...bookTheLodge, id: bookTheCabin.id, addedAt: bookTheCabin.addedAt },
    });
  });

  it("refuses an owner outside the Household", () => {
    expect(editActionItem({ ...editing, replacement: { ...bookTheLodge, owner: jordanId } })).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
  });

  it("refuses a Meeting's ActionItem, and says one it doesn't hold isn't there, whoever the new owner is", () => {
    for (const owner of [samId, jordanId]) {
      const replacement = { ...bookTheLodge, owner };
      for (const { id } of fromAMeeting) {
        expect(editActionItem({ ...editing, id, replacement })).toEqual({ ok: false, error: "action-item-from-a-meeting" });
      }
      expect(editActionItem({ ...editing, id: newId, replacement })).toEqual({ ok: false, error: "action-item-not-found" });
    }
  });
});

describe("removeActionItem", () => {
  it("picks out one added by hand, and refuses a Meeting's and one it doesn't hold", () => {
    const held = { fromMeetings: [aMeeting], addedByHand: [callTheInsurer, bookTheCabin] };

    expect(removeActionItem(held, bookTheCabin.id)).toEqual({ ok: true, value: bookTheCabin.id });
    for (const { id } of fromAMeeting) {
      expect(removeActionItem(held, id)).toEqual({ ok: false, error: "action-item-from-a-meeting" });
    }
    expect(removeActionItem(held, newId)).toEqual({ ok: false, error: "action-item-not-found" });
  });
});

describe("after a write", () => {
  it("says the ActionItem isn't there when it was deleted before the write landed", () => {
    const notFound = { ok: false, error: "action-item-not-found" };

    expect(afterActionItemReplaced("missed", bookTheCabin)).toEqual(notFound);
    expect(afterActionItemFound("missed")).toEqual(notFound);
    expect(afterActionItemFound("matched")).toEqual({ ok: true, value: undefined });
  });
});

describe("chooseActionItemOwner", () => {
  const [cabin] = fromAMeeting;
  if (!cabin) throw new Error("The Meeting has an ActionItem");
  const choosing = {
    household: alexAndSam,
    fromMeetings: [aMeeting],
    addedByHand: [callTheInsurer],
    id: cabin.id,
    memberId: samId,
  };

  it("gives a Meeting's ActionItem to a Member of the Household, and shows it as theirs", () => {
    const chosen = chooseActionItemOwner(choosing);

    expect(chosen).toEqual({ ok: true, value: { id: cabin.id, memberId: samId } });
    if (!chosen.ok) return;
    const list = toActionItemList({ ...choosing, completions: [], chosenOwners: [chosen.value] });
    expect(list.actionItems.find(({ id }) => id === cabin.id)?.owner).toEqual({ kind: "member", memberId: samId });
  });

  it.each([
    ["one the Household doesn't hold, whoever it's for", { fromMeetings: [], memberId: jordanId }, "action-item-not-found"],
    ["one added by hand", { id: callTheInsurer.id }, "action-item-added-by-hand"],
    ["someone outside the Household", { memberId: jordanId }, "member-not-in-household"],
  ])("refuses %s", (_, change, error) => {
    expect(chooseActionItemOwner({ ...choosing, ...change })).toEqual({ ok: false, error });
  });
});

describe("toActionItemsExport", () => {
  it("writes each ActionItem added by hand with when it was added, and when each one done was marked", () => {
    expect(toActionItemsExport({ addedByHand: [bookTheCabin], completions: [{ id: callTheInsurer.id, doneAt: now }], chosenOwners: [] })).toEqual({
      addedByHand: [
        {
          id: bookTheCabin.id,
          text: "Book the cabin",
          owner: { kind: "member", memberId: alexId },
          dueOn: "2026-12-12",
          addedAt: "2026-11-20T09:30:00.000Z",
        },
      ],
      done: [{ id: callTheInsurer.id, doneAt: "2026-11-21T09:30:00.000Z" }],
      chosenOwners: [],
    });
  });

  it("writes the owner chosen for each of the Meetings' ActionItems, in the order of their ids", () => {
    const [first, second] = fromAMeeting.map(({ id }) => ({ id, memberId: samId }));
    if (!first || !second) throw new Error("The Meeting has two ActionItems");

    expect(toActionItemsExport({ addedByHand: [], completions: [], chosenOwners: [second, first] })).toEqual({
      addedByHand: [],
      done: [],
      chosenOwners: [first, second],
    });
  });

  it("writes them in the order they were added or done, then by id", () => {
    const doneAt = now.toISOString();
    const completions = outOfOrder.map(({ id }) => ({ id, doneAt: now }));

    expect(toActionItemsExport({ addedByHand: outOfOrder, completions, chosenOwners: [] })).toEqual({
      addedByHand: inOrder.map((id) => expect.objectContaining({ id })),
      done: [...inOrder].sort().map((id) => ({ id, doneAt })),
      chosenOwners: [],
    });
  });
});
