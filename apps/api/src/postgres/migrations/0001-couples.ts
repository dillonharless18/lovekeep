import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("couples")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .execute();

  await db.schema
    .createTable("members")
    .addColumn("couple_id", "uuid", (column) =>
      column.notNull().references("couples.id").onDelete("cascade"),
    )
    .addColumn("position", "smallint", (column) => column.notNull())
    .addColumn("name", "text", (column) => column.notNull())
    .addPrimaryKeyConstraint("members_pkey", ["couple_id", "position"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("members").execute();
  await db.schema.dropTable("couples").execute();
};
