import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("started_by", "uuid").addColumn("started_on_phone", "uuid").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("started_on_phone").dropColumn("started_by").execute();
};
