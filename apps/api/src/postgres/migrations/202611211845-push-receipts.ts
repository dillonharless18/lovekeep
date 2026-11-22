import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("push_receipts")
    .addColumn("receipt_id", "text", (column) => column.primaryKey())
    .addColumn("token", "text", (column) =>
      column.notNull().references("device_tokens.token").onDelete("cascade"),
    )
    .addColumn("member_id", "uuid", (column) =>
      column.notNull().references("members.id").onDelete("cascade"),
    )
    .addColumn("sent_at", "timestamptz", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("push_receipts_sent_at").on("push_receipts").column("sent_at").execute();
  await db.schema.createIndex("push_receipts_token").on("push_receipts").column("token").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("push_receipts").execute();
};
