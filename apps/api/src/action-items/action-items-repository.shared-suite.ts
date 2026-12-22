import { ActionItemId, MAX_ACTION_ITEMS_ADDED_BY_HAND } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { bookTheCabin, callTheInsurer, jordansErrand } from "../testing/action-items";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

const errandNumbered = (n: number): HandAddedActionItem => ({
  ...callTheInsurer,
  id: ActionItemId.parse(`6a000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
});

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
          addedByHandAtMost: MAX_ACTION_ITEMS_ADDED_BY_HAND,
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

      expect(await repository.add(alexAndSam.id, { actionItem: bookTheCabin, addedByHandAtMost: 1 })).toEqual({
        ok: true,
        value: undefined,
      });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await holding([alexAndSam, bookTheCabin]);

      const racing = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          repository.add(alexAndSam.id, { actionItem: errandNumbered(n), addedByHandAtMost: 2 }),
        ),
      );

      expect(racing.filter(({ ok }) => ok)).toHaveLength(1);
      expect(racing).toContainEqual({ ok: false, error: "too-many-action-items-added-by-hand" });
      expect(await repository.addedByHand(alexAndSam.id)).toHaveLength(2);
    });

    it("deletes a Household's ActionItems, again without complaint, and no other's", async () => {
      const repository = await holding([alexAndSam, bookTheCabin], [jordanAndRiley, jordansErrand]);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.addedByHand(alexAndSam.id)).toEqual([]);
      expect(await repository.addedByHand(jordanAndRiley.id)).toEqual([jordansErrand]);
    });
  });
};
