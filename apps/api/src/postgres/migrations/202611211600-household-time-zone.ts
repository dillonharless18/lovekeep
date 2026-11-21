import { sql, type Kysely } from "kysely";

export const HOUSEHOLD_TIME_ZONE_WITHOUT_A_SCHEDULE = "UTC";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("households").addColumn("time_zone", "text").execute();
  await sql`
    update households
    set time_zone = coalesce(
      (select rule ->> 'timeZone' from meeting_schedules where meeting_schedules.household_id = households.id),
      ${HOUSEHOLD_TIME_ZONE_WITHOUT_A_SCHEDULE}
    )
  `.execute(db);
  await db.schema.alterTable("households").alterColumn("time_zone", (column) => column.setNotNull()).execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("households").dropColumn("time_zone").execute();
};
