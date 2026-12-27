import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("topics").addColumn("private_since", "timestamptz").execute();
  await sql`update topics set private_since = added_at where private`.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("topics").dropColumn("private_since").execute();
};
