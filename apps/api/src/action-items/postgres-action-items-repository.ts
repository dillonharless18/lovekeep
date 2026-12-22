import { ActionItemId, err, LocalDate, MemberId, ok } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../postgres/database";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

const toHandAddedActionItem = (row: Selectable<Database["action_items"]>): HandAddedActionItem => ({
  id: ActionItemId.parse(row.id),
  text: row.text,
  owner: MemberId.parse(row.owner_member_id),
  dueOn: row.due_on === null ? null : LocalDate.parse(row.due_on),
  addedAt: row.added_at,
});

export const makePostgresActionItemsRepository = (db: Kysely<Database>): ActionItemsRepository => ({
  addedByHand: async (householdId) => {
    const rows = await db
      .selectFrom("action_items")
      .selectAll()
      .where("household_id", "=", householdId)
      .orderBy("added_at")
      .orderBy("id")
      .execute();
    return rows.map(toHandAddedActionItem);
  },

  add: (householdId, { actionItem, listHoldsAtMost }) =>
    db.transaction().execute(async (trx) => {
      // NO KEY UPDATE serialises racing adds without blocking the FK checks' KEY SHARE locks.
      await trx.selectFrom("households").select("id").where("id", "=", householdId).forNoKeyUpdate().execute();
      const { count } = await trx
        .selectFrom("action_items")
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .where("household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      if (Number(count) >= listHoldsAtMost) return err("action-item-list-full");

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

  deleteFor: async (householdId) => {
    await db.deleteFrom("action_items").where("household_id", "=", householdId).execute();
  },
});
