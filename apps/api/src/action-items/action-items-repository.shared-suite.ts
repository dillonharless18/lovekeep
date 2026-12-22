import { ActionItemId, MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND, MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { bookTheCabin, callTheInsurer, jordansErrand } from "../testing/action-items";
import { alexAndSam, jordanAndRiley } from "../testing/households";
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
  id: ActionItemId.parse("2a000000-0000-4000-8000-000000000001"),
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
      await repository.markDone(alexAndSam.id, bookTheCabinDone);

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
        await repository.markDone(alexAndSam.id, { id: actionItem.id, doneAt: actionItem.addedAt });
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

      await repository.markDone(alexAndSam.id, meetingsItemDone);
      await repository.markDone(alexAndSam.id, bookTheCabinDone);
      await repository.markDone(alexAndSam.id, { ...bookTheCabinDone, doneAt: new Date("2026-11-25T08:00:00.000Z") });

      expect(new Set(await repository.completions(alexAndSam.id))).toEqual(new Set([bookTheCabinDone, meetingsItemDone]));
      expect(await repository.completions(jordanAndRiley.id)).toEqual([]);
    });

    it("reopens a done ActionItem, again without complaint, and never through another Household", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone);

      await repository.reopen(jordanAndRiley.id, bookTheCabin.id);
      expect(await repository.completions(alexAndSam.id)).toEqual([bookTheCabinDone]);

      await repository.reopen(alexAndSam.id, bookTheCabin.id);
      await repository.reopen(alexAndSam.id, bookTheCabin.id);
      expect(await repository.completions(alexAndSam.id)).toEqual([]);
    });

    it("deletes a Household's ActionItems, again without complaint, and no other's", async () => {
      const repository = await holding([alexAndSam, bookTheCabin], [jordanAndRiley, jordansErrand]);
      await repository.markDone(alexAndSam.id, bookTheCabinDone);
      await repository.markDone(jordanAndRiley.id, jordansErrandDone);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.addedByHand(alexAndSam.id)).toEqual([]);
      expect(await repository.completions(alexAndSam.id)).toEqual([]);
      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
      expect(await repository.completions(jordanAndRiley.id)).toEqual([jordansErrandDone]);
    });
  });
};
