import type { Kysely } from "kysely";
import type { Database } from "../postgres/database";
import type { Couple } from "./core";
import type { CouplesRepository } from "./ports";

export const makePostgresCouplesRepository = (
  db: Kysely<Database>,
): CouplesRepository => ({
  findById: async (id) => {
    const members = await db
      .selectFrom("members")
      .select(["name"])
      .where("couple_id", "=", id)
      .orderBy("position")
      .execute();

    const [first, second] = members;
    if (!first || !second) return undefined;
    return { id, members: [{ name: first.name }, { name: second.name }] };
  },

  save: async (couple: Couple) => {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("couples")
        .values({ id: couple.id })
        .onConflict((conflict) => conflict.column("id").doNothing())
        .execute();
      await trx.deleteFrom("members").where("couple_id", "=", couple.id).execute();
      await trx
        .insertInto("members")
        .values(
          couple.members.map((member, position) => ({
            couple_id: couple.id,
            position,
            name: member.name,
          })),
        )
        .execute();
    });
  },
});
