import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import {
  alexAndSam,
  alexIdentity as alex,
  jordanAndRiley,
  jordanId,
  jordanIdentity as jordan,
  samId,
} from "../testing/households";
import { makeFakeActionItemsRepository } from "./fake-action-items-repository";
import { makeActionItems } from "./shell";

const now = new Date("2026-11-21T09:30:00.000Z");
const stranger = { provider: "apple", subject: "apple-stranger" } as const;
const callTheInsurer = { text: "Call the insurer", owner: samId, dueOn: "2026-12-01" };
const pickUpTheDryCleaning = { text: "Pick up the dry cleaning", owner: jordanId, dueOn: null };

const makeTestActionItems = () => {
  const actionItems = makeActionItems({
    householdsRepository: makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]),
    actionItemsRepository: makeFakeActionItemsRepository(),
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
  });

  const listedFor = async (identity: typeof alex) => {
    const listed = await actionItems.listActionItemsFor(identity);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.actionItems;
  };

  return { actionItems, listedFor };
};

describe("ActionItems", () => {
  it("lists an ActionItem added by hand with no Meeting behind it, only for its Household", async () => {
    const { actionItems, listedFor } = makeTestActionItems();

    const added = await actionItems.addActionItemFor(alex, callTheInsurer);

    const view = { id: expect.any(String), ...callTheInsurer, owner: { kind: "member", memberId: samId } };
    expect(added).toEqual({ ok: true, value: view });
    expect(await listedFor(alex)).toEqual([view]);
    expect(await listedFor(jordan)).toEqual([]);
  });

  it("adds nothing for an owner in another Household", async () => {
    const { actionItems, listedFor } = makeTestActionItems();

    expect(await actionItems.addActionItemFor(alex, pickUpTheDryCleaning)).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
    expect(await listedFor(alex)).toEqual([]);
    expect(await listedFor(jordan)).toEqual([]);
  });

  it("does nothing for someone without a Household", async () => {
    const { actionItems } = makeTestActionItems();
    const notSetUp = { ok: false, error: "household-not-set-up" };

    expect(await actionItems.listActionItemsFor(stranger)).toEqual(notSetUp);
    expect(await actionItems.addActionItemFor(stranger, callTheInsurer)).toEqual(notSetUp);
  });
});
