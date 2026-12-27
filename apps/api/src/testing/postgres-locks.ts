import { sql, type Kysely } from "kysely";
import type { Database } from "../postgres/database";

export const statementsWaitingForALock = async (db: Kysely<Database>) => {
  const { rows } = await sql<{ waiting: number }>`
    select count(*)::int as waiting from pg_stat_activity where wait_event_type = 'Lock'`.execute(db);
  return rows[0]?.waiting;
};
