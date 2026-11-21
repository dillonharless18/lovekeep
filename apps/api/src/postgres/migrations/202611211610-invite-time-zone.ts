import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await sql`
    update households
    set time_zone = ms.rule ->> 'timeZone'
    from meeting_schedules ms
    where ms.household_id = households.id
      and ms.rule ->> 'timeZone' is not null
      and households.time_zone is distinct from ms.rule ->> 'timeZone'
  `.execute(db);
  await db.schema.alterTable("meeting_schedules").addColumn("invite_time_zone", "text").execute();
  await sql`
    update meeting_schedules
    set invite_time_zone = coalesce(
      rule ->> 'timeZone',
      (select time_zone from households where households.id = meeting_schedules.household_id)
    )
  `.execute(db);
  await db.schema
    .alterTable("meeting_schedules")
    .alterColumn("invite_time_zone", (column) => column.setNotNull())
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meeting_schedules").dropColumn("invite_time_zone").execute();
};
