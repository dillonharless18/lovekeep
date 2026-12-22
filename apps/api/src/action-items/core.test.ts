import { ActionItemId, MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { bookTheCabin, callTheInsurer } from "../testing/action-items";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import { addActionItem, findActionItem, toActionItemList, toActionItemsExport } from "./core";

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

describe("toActionItemList", () => {
  it("lists the Meetings' ActionItems, then those added by hand, each with its owner", () => {
    const list = toActionItemList({ fromMeetings: fromAMeeting, addedByHand: [bookTheCabin, callTheInsurer], completions: [] });

    expect(list.actionItems).toEqual([
      ...fromAMeeting,
      { id: bookTheCabin.id, text: "Book the cabin", owner: { kind: "member", memberId: alexId }, dueOn: "2026-12-12" },
      { id: callTheInsurer.id, text: "Call the insurer", owner: { kind: "member", memberId: samId }, dueOn: null },
    ]);
  });

  it("lists them in the order they were added, then by id", () => {
    expect(toActionItemList({ fromMeetings: [], addedByHand: outOfOrder, completions: [] }).actionItems.map(({ id }) => id)).toEqual(inOrder);
  });

  it("lists those added by hand when the Household has had no Meeting", () => {
    const list = toActionItemList({ fromMeetings: [], addedByHand: [callTheInsurer], completions: [] });

    expect(list.actionItems.map(({ text }) => text)).toEqual(["Call the insurer"]);
  });

  it("leaves out those that are done, wherever they came from", () => {
    const [fromTheMeeting, stillOpen] = fromAMeeting;
    if (!fromTheMeeting || !stillOpen) throw new Error("The Meeting has two ActionItems");
    const completions = [fromTheMeeting, bookTheCabin].map(({ id }) => ({ id, doneAt: now }));

    const list = toActionItemList({ fromMeetings: fromAMeeting, addedByHand: [bookTheCabin, callTheInsurer], completions });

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
});

describe("findActionItem", () => {
  it("finds one from a Meeting or added by hand, and no other", () => {
    const held = { fromMeetings: fromAMeeting, addedByHand: [bookTheCabin] };

    for (const { id } of [...fromAMeeting, bookTheCabin]) expect(findActionItem(held, id)).toEqual({ ok: true, value: id });
    expect(findActionItem(held, callTheInsurer.id)).toEqual({ ok: false, error: "action-item-not-found" });
  });
});

describe("toActionItemsExport", () => {
  it("writes each ActionItem added by hand with when it was added, and when each one done was marked", () => {
    expect(toActionItemsExport({ addedByHand: [bookTheCabin], completions: [{ id: callTheInsurer.id, doneAt: now }] })).toEqual({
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
    });
  });

  it("writes them in the order they were added or done, then by id", () => {
    const doneAt = now.toISOString();
    const completions = outOfOrder.map(({ id }) => ({ id, doneAt: now }));

    expect(toActionItemsExport({ addedByHand: outOfOrder, completions })).toEqual({
      addedByHand: inOrder.map((id) => expect.objectContaining({ id })),
      done: [...inOrder].sort().map((id) => ({ id, doneAt })),
    });
  });
});
