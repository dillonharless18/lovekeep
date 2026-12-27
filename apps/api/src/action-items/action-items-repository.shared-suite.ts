import { ActionItemId, MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND, MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import {
  aMeetingsActionItemId,
  anotherMeetingsActionItemId,
  bookTheCabin,
  callTheInsurer,
  jordansErrand,
} from "../testing/action-items";
import { alexAndSam, alexId, jordanAndRiley, jordanId, samId } from "../testing/households";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

const limits = {
  openAddedByHandAtMost: MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
  addedByHandAtMost: MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
};

const errandNumbered = (n: number): HandAddedActionItem => ({
  ...callTheInsurer,
  id: ActionItemId.parse(`6a000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
});

const bookTheCabinDone = { id: bookTheCabin.id, doneAt: new Date("2026-11-22T08:00:00.000Z") };
const jordansErrandDone = { id: jordansErrand.id, doneAt: new Date("2026-11-22T08:00:00.000Z") };
const meetingsItemDone = {
  id: aMeetingsActionItemId,
  doneAt: new Date("2026-11-23T08:00:00.000Z"),
};

export const describeActionItemsRepository = (
  name: string,
  makeRepository: (households: readonly Household[]) => Promise<ActionItemsRepository>,
) => {
  describe(`ActionItemsRepository: ${name}`, () => {
    const holding = async (...held: readonly (readonly [Household, HandAddedActionItem])[]) => {
      const repository = await makeRepository([alexAndSam, jordanAndRiley]);
      for (const [household, actionItem] of held) {
        const added = await repository.add(household.id, {
          actionItem,
          ...limits,
        });
        if (!added.ok) throw new Error(added.error);
      }
      return repository;
    };

    it("lists the ActionItems a Household added by hand, and only its own", async () => {
      const repository = await holding(
        [alexAndSam, callTheInsurer],
        [jordanAndRiley, jordansErrand],
        [alexAndSam, bookTheCabin],
      );

      expect(new Set(await repository.addedByHand(alexAndSam.id))).toEqual(new Set([bookTheCabin, callTheInsurer]));
      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
    });

    it("lists none for a Household that hasn't added any", async () => {
      expect(await (await holding()).addedByHand(alexAndSam.id)).toEqual([]);
    });

    it("counts only the Household's own ActionItems toward its limit", async () => {
      const repository = await holding([jordanAndRiley, jordansErrand]);

      expect(await repository.add(alexAndSam.id, { actionItem: bookTheCabin, ...limits, openAddedByHandAtMost: 1 })).toEqual({
        ok: true,
        value: undefined,
      });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);

      const racing = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          repository.add(alexAndSam.id, { actionItem: errandNumbered(n), ...limits, openAddedByHandAtMost: 2 }),
        ),
      );

      expect(racing.filter(({ ok }) => ok)).toHaveLength(1);
      expect(racing).toContainEqual({ ok: false, error: "too-many-action-items-added-by-hand" });
      expect(await repository.addedByHand(alexAndSam.id)).toHaveLength(2);
    });

    it("counts only open ActionItems toward the limit", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");

      expect(await repository.add(alexAndSam.id, { actionItem: callTheInsurer, ...limits, openAddedByHandAtMost: 1 })).toEqual({
        ok: true,
        value: undefined,
      });
    });

    it("refuses another once it stores as many as it may, however many are done", async () => {
      const repository = await holding();
      const addThenFinish = async (n: number) => {
        const actionItem = errandNumbered(n);
        const added = await repository.add(alexAndSam.id, { actionItem, openAddedByHandAtMost: 1, addedByHandAtMost: 3 });
        await repository.markDone(alexAndSam.id, { id: actionItem.id, doneAt: actionItem.addedAt }, "added-by-hand");
        return added.ok;
      };

      expect([await addThenFinish(1), await addThenFinish(2), await addThenFinish(3), await addThenFinish(4)]).toEqual([
        true,
        true,
        true,
        false,
      ]);
      expect(await repository.addedByHand(alexAndSam.id)).toHaveLength(3);
    });

    it("keeps when each ActionItem was first marked done, a Meeting's included, only for its Household", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);

      await repository.markDone(alexAndSam.id, meetingsItemDone, "from-a-meeting");
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");
      await repository.markDone(alexAndSam.id, { ...bookTheCabinDone, doneAt: new Date("2026-11-25T08:00:00.000Z") }, "added-by-hand");

      expect(new Set(await repository.completions(alexAndSam.id))).toEqual(new Set([bookTheCabinDone, meetingsItemDone]));
      expect(await repository.completions(jordanAndRiley.id)).toEqual([]);
    });

    it("misses when marking done one added by hand that it doesn't hold, and stores nothing", async () => {
      const repository = await holding([jordanAndRiley, jordansErrand]);

      expect(await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand")).toBe("missed");
      expect(await repository.markDone(alexAndSam.id, jordansErrandDone, "added-by-hand")).toBe("missed");
      expect(await repository.completions(alexAndSam.id)).toEqual([]);

      expect(await repository.markDone(alexAndSam.id, meetingsItemDone, "from-a-meeting")).toBe("matched");
      expect(await repository.completions(alexAndSam.id)).toEqual([meetingsItemDone]);
    });

    it("reopens a done ActionItem, again without complaint, and never through another Household", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");

      await repository.reopen(jordanAndRiley.id, bookTheCabin.id);
      expect(await repository.completions(alexAndSam.id)).toEqual([bookTheCabinDone]);

      await repository.reopen(alexAndSam.id, bookTheCabin.id);
      await repository.reopen(alexAndSam.id, bookTheCabin.id);
      expect(await repository.completions(alexAndSam.id)).toEqual([]);
    });

    it("replaces an ActionItem's text, owner and due date, leaving the rest and whether it's done", async () => {
      const repository = await holding([alexAndSam, bookTheCabin], [alexAndSam, callTheInsurer]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");
      const bookTheLodge = { ...bookTheCabin, text: "Book the lodge", owner: callTheInsurer.owner, dueOn: null };

      const addedLater = { ...bookTheLodge, addedAt: new Date("2026-11-25T08:00:00.000Z") };
      expect(await repository.replace(alexAndSam.id, addedLater)).toBe("matched");

      expect(new Set(await repository.addedByHand(alexAndSam.id))).toEqual(new Set([bookTheLodge, callTheInsurer]));
      expect(await repository.completions(alexAndSam.id)).toEqual([bookTheCabinDone]);
    });

    it("misses when asked to replace one it doesn't hold, or another Household's", async () => {
      const repository = await holding([jordanAndRiley, jordansErrand]);

      expect(await repository.replace(alexAndSam.id, bookTheCabin)).toBe("missed");
      expect(await repository.replace(alexAndSam.id, { ...bookTheCabin, id: jordansErrand.id })).toBe("missed");

      expect(await repository.addedByHand(alexAndSam.id)).toEqual([]);
      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
    });

    it("removes an ActionItem and its completion, and misses once it's gone", async () => {
      const repository = await holding([alexAndSam, bookTheCabin], [alexAndSam, callTheInsurer]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");
      await repository.markDone(alexAndSam.id, meetingsItemDone, "from-a-meeting");

      expect(await repository.remove(alexAndSam.id, bookTheCabin.id)).toBe("matched");
      expect(await repository.remove(alexAndSam.id, bookTheCabin.id)).toBe("missed");

      expect(await repository.addedByHand(alexAndSam.id)).toEqual([callTheInsurer]);
      expect(await repository.completions(alexAndSam.id)).toEqual([meetingsItemDone]);
    });

    it("never removes another Household's ActionItem, nor the completion of one it doesn't hold", async () => {
      const repository = await holding([jordanAndRiley, jordansErrand]);
      await repository.markDone(jordanAndRiley.id, jordansErrandDone, "added-by-hand");
      await repository.markDone(alexAndSam.id, meetingsItemDone, "from-a-meeting");

      expect(await repository.remove(alexAndSam.id, jordansErrand.id)).toBe("missed");
      expect(await repository.remove(alexAndSam.id, meetingsItemDone.id)).toBe("missed");

      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
      expect(await repository.completions(jordanAndRiley.id)).toEqual([jordansErrandDone]);
      expect(await repository.completions(alexAndSam.id)).toEqual([meetingsItemDone]);
    });

    it.each([
      ["open", { openAddedByHandAtMost: 1, addedByHandAtMost: 9 }, false],
      ["stored", { openAddedByHandAtMost: 9, addedByHandAtMost: 1 }, true],
    ] as const)("frees a place among those %s when one is removed", async (_, tightLimits, done) => {
      const repository = await holding([alexAndSam, bookTheCabin]);
      if (done) await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");
      const addAnother = () => repository.add(alexAndSam.id, { actionItem: callTheInsurer, ...tightLimits });
      expect((await addAnother()).ok).toBe(false);

      await repository.remove(alexAndSam.id, bookTheCabin.id);

      expect((await addAnother()).ok).toBe(true);
    });

    it("keeps the last owner chosen for each of a Meeting's ActionItems", async () => {
      const repository = await holding();

      expect(await repository.chooseOwner(alexAndSam.id, { id: aMeetingsActionItemId, memberId: alexId })).toEqual({
        ok: true,
        value: undefined,
      });
      await repository.chooseOwner(alexAndSam.id, { id: anotherMeetingsActionItemId, memberId: alexId });
      await repository.chooseOwner(alexAndSam.id, { id: aMeetingsActionItemId, memberId: samId });

      expect(new Set(await repository.chosenOwners(alexAndSam.id))).toEqual(
        new Set([
          { id: aMeetingsActionItemId, memberId: samId },
          { id: anotherMeetingsActionItemId, memberId: alexId },
        ]),
      );
    });

    it("never changes the owner another Household chose for the same id", async () => {
      const repository = await holding();
      const jordans = { id: aMeetingsActionItemId, memberId: jordanId };
      await repository.chooseOwner(jordanAndRiley.id, jordans);
      expect(await repository.chosenOwners(alexAndSam.id)).toEqual([]);

      await repository.chooseOwner(alexAndSam.id, { id: aMeetingsActionItemId, memberId: alexId });

      expect(await repository.chosenOwners(jordanAndRiley.id)).toEqual([jordans]);
    });

    it("refuses an owner who isn't a Member of the Household, and keeps the one it had", async () => {
      const repository = await holding();
      const alexs = { id: aMeetingsActionItemId, memberId: alexId };
      await repository.chooseOwner(alexAndSam.id, alexs);

      expect(await repository.chooseOwner(alexAndSam.id, { ...alexs, memberId: jordanId })).toEqual({
        ok: false,
        error: "member-not-in-household",
      });

      expect(await repository.chosenOwners(alexAndSam.id)).toEqual([alexs]);
    });

    it("refuses to choose an owner once the Household is deleted", async () => {
      const repository = await makeRepository([]);

      expect(await repository.chooseOwner(alexAndSam.id, { id: aMeetingsActionItemId, memberId: samId })).toEqual({
        ok: false,
        error: "member-not-in-household",
      });

      expect(await repository.chosenOwners(alexAndSam.id)).toEqual([]);
    });

    it("deletes a Household's ActionItems, again without complaint, and no other's", async () => {
      const repository = await holding([alexAndSam, bookTheCabin], [jordanAndRiley, jordansErrand]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone, "added-by-hand");
      await repository.markDone(jordanAndRiley.id, jordansErrandDone, "added-by-hand");
      const jordans = { id: aMeetingsActionItemId, memberId: jordanId };
      await repository.chooseOwner(alexAndSam.id, { id: aMeetingsActionItemId, memberId: alexId });
      await repository.chooseOwner(jordanAndRiley.id, jordans);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.addedByHand(alexAndSam.id)).toEqual([]);
      expect(await repository.completions(alexAndSam.id)).toEqual([]);
      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
      expect(await repository.completions(jordanAndRiley.id)).toEqual([jordansErrandDone]);
      expect(await repository.chosenOwners(alexAndSam.id)).toEqual([]);
      expect(await repository.chosenOwners(jordanAndRiley.id)).toEqual([jordans]);
    });
  });
};
