import { Kysely, PostgresDialect, type Generated, type JSONColumnType } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import pg from "pg";
import * as initialSchema from "./migrations/0001-couples";
import * as signIn from "./migrations/0002-sign-in";
import * as households from "./migrations/202611011200-households";
import * as topics from "./migrations/202611201206-topics";
import * as meetingScheduleAndMeetings from "./migrations/202611201200-meeting-schedule-and-meetings";

export type Database = {
  households: { id: string; language: string };
  members: {
    id: string;
    household_id: string;
    position: number;
    name: string;
    email: string | null;
    identity_provider: string | null;
    identity_subject: string | null;
  };
  sessions: {
    token_hash: string;
    identity_provider: string;
    identity_subject: string;
    created_at: Generated<Date>;
  };
  topics: {
    id: string;
    household_id: string;
    author_member_id: string;
    text: string;
    private: boolean;
    position: number;
    added_at: Date;
  };
  // pg sends a JavaScript array as a Postgres array, not JSON, so jsonb
  // columns are written as JSON text.
  meeting_schedules: {
    household_id: string;
    rule: JSONColumnType<object, string, string>;
    changes: JSONColumnType<object, string, string>;
    invite_sequence: number;
    invite_holders: JSONColumnType<object, string, string>;
    invite_up_to_date: boolean;
  };
  invite_sends: {
    id: Generated<string>;
    identity_hash: string;
    at: Date;
    recipients: number;
  };
  meetings: {
    id: string;
    household_id: string;
    status: string;
    started_at: Date;
  };
};

export const connectDatabase = (connectionString: string) =>
  new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString }),
    }),
  });

export const migrations: Record<string, Migration> = {
  "0001-couples": initialSchema,
  "0002-sign-in": signIn,
  // From here on, migrations are named by UTC time (YYYYMMDDHHMM-slug), so
  // tickets built in parallel don't claim the same number.
  "202611011200-households": households,
  "202611201206-topics": topics,
  "202611201200-meeting-schedule-and-meetings": meetingScheduleAndMeetings,
};

export const makeMigrator = (
  db: Kysely<Database>,
  available: Record<string, Migration> = migrations,
) =>
  new Migrator({
    db,
    provider: { getMigrations: async () => available },
    // A branch's migration may land after a later-named one from another
    // branch has already run; it still applies.
    allowUnorderedMigrations: true,
  });

export const migrateToLatest = async (db: Kysely<Database>) => {
  const { error } = await makeMigrator(db).migrateToLatest();
  if (error) throw error;
};
