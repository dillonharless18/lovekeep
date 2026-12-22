import { ActionItemId, MAX_ACTION_ITEMS_ADDED_BY_HAND } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { bookTheCabin, callTheInsurer } from "../testing/action-items";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import { addActionItem, toActionItemList, toActionItemsExport } from "./core";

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
    const list = toActionItemList({ fromMeetings: fromAMeeting, addedByHand: [bookTheCabin, callTheInsurer] });

    expect(list.actionItems).toEqual([
      ...fromAMeeting,
      { id: bookTheCabin.id, text: "Book the cabin", owner: { kind: "member", memberId: alexId }, dueOn: "2026-12-12" },
      { id: callTheInsurer.id, text: "Call the insurer", owner: { kind: "member", memberId: samId }, dueOn: null },
    ]);
  });

  it("lists them in the order they were added, then by id", () => {
    expect(toActionItemList({ fromMeetings: [], addedByHand: outOfOrder }).actionItems.map(({ id }) => id)).toEqual(inOrder);
  });

  it("lists those added by hand when the Household has had no Meeting", () => {
    const list = toActionItemList({ fromMeetings: [], addedByHand: [callTheInsurer] });

    expect(list.actionItems.map(({ text }) => text)).toEqual(["Call the insurer"]);
  });
});

describe("addActionItem", () => {
  const renewPassports = { text: "Renew the passports", owner: samId, dueOn: "2027-01-15" };
  const adding = { household: alexAndSam, addedByHand: [], id: newId, now, actionItem: renewPassports };

  it("gives any Member of the Household the task, whether or not they're linked", () => {
    expect(addActionItem(adding)).toEqual({
      ok: true,
      value: {
        actionItem: { id: newId, ...renewPassports, addedAt: now },
        addedByHandAtMost: MAX_ACTION_ITEMS_ADDED_BY_HAND,
      },
    });
  });

  it("refuses an owner outside the Household", () => {
    expect(addActionItem({ ...adding, actionItem: { ...renewPassports, owner: jordanId } })).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
  });

  it("refuses one more than the list holds", () => {
    const full = Array.from({ length: MAX_ACTION_ITEMS_ADDED_BY_HAND }, () => bookTheCabin);

    expect(addActionItem({ ...adding, addedByHand: full.slice(1) }).ok).toBe(true);
    expect(addActionItem({ ...adding, addedByHand: full })).toEqual({ ok: false, error: "too-many-action-items-added-by-hand" });
  });
});

describe("toActionItemsExport", () => {
  it("writes each ActionItem added by hand, with when it was added", () => {
    expect(toActionItemsExport([bookTheCabin])).toEqual({
      addedByHand: [
        {
          id: bookTheCabin.id,
          text: "Book the cabin",
          owner: { kind: "member", memberId: alexId },
          dueOn: "2026-12-12",
          addedAt: "2026-11-20T09:30:00.000Z",
        },
      ],
    });
  });

  it("writes them in the order they were added, then by id", () => {
    expect(toActionItemsExport(outOfOrder)).toEqual({ addedByHand: inOrder.map((id) => expect.objectContaining({ id })) });
  });
});
