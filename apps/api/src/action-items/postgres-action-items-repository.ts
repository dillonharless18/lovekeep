import { ActionItemId, err, LocalDate, MemberId, ok, type HouseholdId } from "@lovekeep/shared";
import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

const toHandAddedActionItem = (row: Selectable<Database["action_items"]>): HandAddedActionItem => ({
  id: ActionItemId.parse(row.id),
  text: row.text,
  owner: MemberId.parse(row.owner_member_id),
  dueOn: row.due_on === null ? null : LocalDate.parse(row.due_on),
  addedAt: row.added_at,
});

// KEY SHARE makes a racing remove wait, so it deletes this completion too.
const holdAgainstARacingRemove = (trx: Transaction<Database>, householdId: HouseholdId, id: ActionItemId) =>
  trx
    .selectFrom("action_items")
    .select("id")
    .where("household_id", "=", householdId)
    .where("id", "=", id)
    .forKeyShare()
    .executeTakeFirst();

export const makePostgresActionItemsRepository = (db: Kysely<Database>): ActionItemsRepository => ({
  addedByHand: async (householdId) => {
    const rows = await db.selectFrom("action_items").selectAll().where("household_id", "=", householdId).execute();
    return rows.map(toHandAddedActionItem);
  },

  add: (householdId, { actionItem, openAddedByHandAtMost, addedByHandAtMost }) =>
    db.transaction().execute(async (trx) => {
      await lockHouseholdWithoutBlockingForeignKeyChecks(trx, householdId);
      const { stored, done } = await trx
        .selectFrom("action_items")
        .leftJoin("action_item_completions", (join) =>
          join
            .onRef("action_item_completions.household_id", "=", "action_items.household_id")
            .onRef("action_item_completions.action_item_id", "=", "action_items.id"),
        )
        .select((eb) => [
          eb.fn.countAll<string>().as("stored"),
          eb.fn.count<string>("action_item_completions.action_item_id").as("done"),
        ])
        .where("action_items.household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      const open = Number(stored) - Number(done);
      if (open >= openAddedByHandAtMost || Number(stored) >= addedByHandAtMost) {
        return err("too-many-action-items-added-by-hand");
      }

      await trx
        .insertInto("action_items")
        .values({
          id: actionItem.id,
          household_id: householdId,
          owner_member_id: actionItem.owner,
          text: actionItem.text,
          due_on: actionItem.dueOn,
          added_at: actionItem.addedAt,
        })
        .execute();
      return ok(undefined);
    }),

  replace: async (householdId, { id, text, owner, dueOn }) => {
    const updated = await db
      .updateTable("action_items")
      .set({ text, owner_member_id: owner, due_on: dueOn })
      .where("household_id", "=", householdId)
      .where("id", "=", id)
      .executeTakeFirst();
    return updated.numUpdatedRows > 0n ? "matched" : "missed";
  },

  remove: (householdId, id) =>
    db.transaction().execute(async (trx) => {
      const deleted = await trx
        .deleteFrom("action_items")
        .where("household_id", "=", householdId)
        .where("id", "=", id)
        .executeTakeFirst();
      if (deleted.numDeletedRows === 0n) return "missed";
      await trx
        .deleteFrom("action_item_completions")
        .where("household_id", "=", householdId)
        .where("action_item_id", "=", id)
        .execute();
      return "matched";
    }),

  completions: async (householdId) => {
    const rows = await db
      .selectFrom("action_item_completions")
      .selectAll()
      .where("household_id", "=", householdId)
      .execute();
    return rows.map((row) => ({ id: ActionItemId.parse(row.action_item_id), doneAt: row.done_at }));
  },

  markDone: (householdId, { id, doneAt }, kind) =>
    db.transaction().execute(async (trx) => {
      if (kind === "added-by-hand") {
        const held = await holdAgainstARacingRemove(trx, householdId, id);
        if (!held) return "missed";
      }
      await trx
        .insertInto("action_item_completions")
        .values({ household_id: householdId, action_item_id: id, done_at: doneAt })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      return "matched";
    }),

  reopen: async (householdId, id) => {
    await db
      .deleteFrom("action_item_completions")
      .where("household_id", "=", householdId)
      .where("action_item_id", "=", id)
      .execute();
  },

  chosenOwners: async (householdId) => {
    const rows = await db.selectFrom("action_item_owners").selectAll().where("household_id", "=", householdId).execute();
    return rows.map((row) => ({ id: ActionItemId.parse(row.action_item_id), memberId: MemberId.parse(row.owner_member_id) }));
  },

  chooseOwner: async (householdId, { id, memberId }) => {
    try {
      await db
        .insertInto("action_item_owners")
        .values({ household_id: householdId, action_item_id: id, owner_member_id: memberId })
        .onConflict((conflict) =>
          conflict.columns(["household_id", "action_item_id"]).doUpdateSet({ owner_member_id: memberId }),
        )
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("member-not-in-household");
      throw error;
    }
  },

  deleteFor: async (householdId) => {
    await db.deleteFrom("action_item_owners").where("household_id", "=", householdId).execute();
    await db.deleteFrom("action_item_completions").where("household_id", "=", householdId).execute();
    await db.deleteFrom("action_items").where("household_id", "=", householdId).execute();
  },
});
