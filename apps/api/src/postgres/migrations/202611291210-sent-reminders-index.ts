import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createIndex("reminders_sent_sends_once_until")
    .on("reminders")
    .column("sends_once_until")
    .where(sql.ref("sent_at"), "is not", null)
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropIndex("reminders_sent_sends_once_until").execute();
};
