import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("request_windows")
    .addColumn("key_hash", "text", (column) => column.primaryKey())
    .addColumn("requests", "integer", (column) => column.notNull())
    .addColumn("resets_at", "timestamptz", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("request_windows_resets_at_idx").on("request_windows").column("resets_at").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("request_windows").execute();
};
