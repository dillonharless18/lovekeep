import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await sql`update meeting_schedules set rule = rule - 'timeZone'`.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await sql`
    update meeting_schedules
    set rule = rule || jsonb_build_object('timeZone', households.time_zone)
    from households
    where households.id = meeting_schedules.household_id
  `.execute(db);
};
