import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meeting_schedules").addColumn("invite_time_zone", "text").execute();
  await sql`update meeting_schedules set invite_time_zone = rule ->> 'timeZone'`.execute(db);
  await db.schema
    .alterTable("meeting_schedules")
    .alterColumn("invite_time_zone", (column) => column.setNotNull())
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meeting_schedules").dropColumn("invite_time_zone").execute();
};
