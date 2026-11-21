import { Kysely, PostgresDialect, type Generated, type JSONColumnType } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import pg from "pg";
import * as initialSchema from "./migrations/0001-couples";
import * as signIn from "./migrations/0002-sign-in";
import * as households from "./migrations/202611011200-households";
import * as meetingScheduleAndMeetings from "./migrations/202611201200-meeting-schedule-and-meetings";
import * as topics from "./migrations/202611201206-topics";
import * as reminders from "./migrations/202611211147-reminders";
import * as importantDates from "./migrations/202611211150-important-dates";
import * as meetingConsent from "./migrations/202611211415-meeting-consent";
import * as deviceTokens from "./migrations/202611211830-device-tokens";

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
  important_dates: {
    id: string;
    household_id: string;
    kind: string;
    title: string;
    month: number;
    day: number;
    year: number | null;
    added_at: Date;
  };
  meetings: {
    id: string;
    household_id: string;
    status: string;
    started_at: Date;
    consent: JSONColumnType<object, string, string> | null;
  };
  reminders: {
    id: string;
    household_id: string;
    key: string;
    member_ids: JSONColumnType<string[], string, string>;
    due_at: Date;
    title: string;
    body: string;
  };
  device_tokens: {
    token: string;
    household_id: string;
    member_id: string;
    registered_at: Date;
  };
};

export type DatabaseTimeLimits = {
  readonly connectMs: number;
  readonly statementMs: number;
  readonly answerMs: number;
};

// Startup migrations run on this pool too: one that can run past statementMs (a backfill, or a wait on locks) needs its own connection.
export const DATABASE_TIME_LIMITS: DatabaseTimeLimits = {
  connectMs: 5_000,
  statementMs: 10_000,
  answerMs: 12_000,
};

export const connectDatabase = (connectionString: string, limits: DatabaseTimeLimits = DATABASE_TIME_LIMITS) =>
  new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({
        connectionString,
        connectionTimeoutMillis: limits.connectMs,
        statement_timeout: limits.statementMs,
        query_timeout: limits.answerMs,
      }),
    }),
  });

export const migrations: Record<string, Migration> = {
  "0001-couples": initialSchema,
  "0002-sign-in": signIn,
  "202611011200-households": households,
  "202611201200-meeting-schedule-and-meetings": meetingScheduleAndMeetings,
  "202611201206-topics": topics,
  "202611211147-reminders": reminders,
  "202611211150-important-dates": importantDates,
  "202611211415-meeting-consent": meetingConsent,
  "202611211830-device-tokens": deviceTokens,
};

export const makeMigrator = (
  db: Kysely<Database>,
  available: Record<string, Migration> = migrations,
) =>
  new Migrator({
    db,
    provider: { getMigrations: async () => available },
    // Branches built in parallel can land a migration after a later-named one
    // has already run.
    allowUnorderedMigrations: true,
  });

export const migrateToLatest = async (db: Kysely<Database>) => {
  const { error } = await makeMigrator(db).migrateToLatest();
  if (error) throw error;
};
