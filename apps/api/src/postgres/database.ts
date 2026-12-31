import {
  Kysely,
  PostgresDialect,
  type Generated,
  type JSONColumnType,
  type PostgresCursor,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryResult,
} from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import pg from "pg";
import { describeWithoutMessage } from "./errors";
import * as initialSchema from "./migrations/0001-couples";
import * as signIn from "./migrations/0002-sign-in";
import * as households from "./migrations/202611011200-households";
import * as meetingScheduleAndMeetings from "./migrations/202611201200-meeting-schedule-and-meetings";
import * as topics from "./migrations/202611201206-topics";
import * as reminders from "./migrations/202611211147-reminders";
import * as importantDates from "./migrations/202611211150-important-dates";
import * as meetingConsent from "./migrations/202611211415-meeting-consent";
import * as householdTimeZone from "./migrations/202611211600-household-time-zone";
import * as inviteTimeZone from "./migrations/202611211610-invite-time-zone";
import * as ruleWithoutTimeZone from "./migrations/202611211620-rule-without-time-zone";
import * as deviceTokens from "./migrations/202611211830-device-tokens";
import * as pushReceipts from "./migrations/202611211845-push-receipts";
import * as importantDateLeadTime from "./migrations/202611240450-important-date-lead-time";
import * as rememberedReminderSends from "./migrations/202611241000-remembered-reminder-sends";
import * as meetingAudioVersion from "./migrations/202611241200-meeting-audio-version";
import * as pushReceiptRegistration from "./migrations/202611291200-push-receipt-registration";
import * as sentRemindersIndex from "./migrations/202611291210-sent-reminders-index";
import * as summaries from "./migrations/202611301200-summaries";
import * as meetingFailureReason from "./migrations/202611301210-meeting-failure-reason";
import * as transcriptionUnavailable from "./migrations/202612201800-transcription-unavailable";
import * as meetingProcessingLease from "./migrations/202612201810-meeting-processing-lease";
import * as meetingsUnfinishedProcessingIndex from "./migrations/202612201830-meetings-unfinished-processing-index";
import * as meetingProcessingAttempts from "./migrations/202612201840-meeting-processing-attempts";
import * as reminderOpens from "./migrations/202612211200-reminder-opens";
import * as actionItems from "./migrations/202612222110-action-items";
import * as actionItemCompletions from "./migrations/202612222113-action-item-completions";
import * as actionItemOwners from "./migrations/202612231828-action-item-owners";
import * as householdInvites from "./migrations/202612232145-household-invites";
import * as waitingJoins from "./migrations/202612241330-waiting-joins";
import * as meetingUploadSlots from "./migrations/202612261500-meeting-upload-slots";
import * as meetingUploadSlotNumbers from "./migrations/202612261800-meeting-upload-slot-numbers";
import * as noMeetingAudioVersion from "./migrations/202612261810-no-meeting-audio-version";
import * as meetingRecordingDiscarded from "./migrations/202612262000-meeting-recording-discarded";
import * as meetingStartedOn from "./migrations/202612262100-meeting-started-on";
import * as meetingUploadRecordingNumber from "./migrations/202612262200-meeting-upload-recording-number";
import * as topicPrivateSince from "./migrations/202612271615-topic-private-since";
import * as requestWindows from "./migrations/202612291200-request-windows";
import * as householdClosedToJoiners from "./migrations/202612291300-household-closed-to-joiners";
import * as memberLoveLanguages from "./migrations/202612310149-member-love-languages";
import * as meetingReveals from "./migrations/202612311600-meeting-reveals";

export type Database = {
  households: { id: string; language: string; time_zone: string; closed_to_joiners_until: Date | null };
  members: {
    id: string;
    household_id: string;
    position: number;
    name: string;
    email: string | null;
    identity_provider: string | null;
    identity_subject: string | null;
    first_love_language: string | null;
    second_love_language: string | null;
  };
  household_invites: {
    household_id: string;
    member_id: string;
    code_hash: string;
    expires_at: Date;
    waiting_join_id: string | null;
    joiner_provider: string | null;
    joiner_subject: string | null;
    redeemed_at: Date | null;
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
    private_since: Date | null;
    position: number;
    added_at: Date;
  };
  meeting_schedules: {
    household_id: string;
    rule: JSONColumnType<object, string, string>;
    changes: JSONColumnType<object, string, string>;
    invite_sequence: number;
    invite_holders: JSONColumnType<object, string, string>;
    invite_up_to_date: boolean;
    invite_time_zone: string;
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
    lead_time_days: Generated<number>;
    added_at: Date;
  };
  meetings: {
    id: string;
    household_id: string;
    status: string;
    started_at: Date;
    started_by: string | null;
    started_on_phone: string | null;
    consent: JSONColumnType<object, string, string> | null;
    upload_slot_until: Date | null;
    upload_slot_number: Generated<number>;
    upload_recording_number: number | null;
    recording_discarded: Generated<boolean>;
    failure_reason: string | null;
    processing_lease_until: Date | null;
    processing_attempts: Generated<number>;
  };
  meeting_reveals: {
    meeting_id: string;
    household_id: string;
    member_id: string;
    given_at: Date;
  };
  summaries: {
    meeting_id: string;
    household_id: string;
    summarized_at: Date;
    transcript: JSONColumnType<object, string, string>;
    items: JSONColumnType<object, string, string>;
  };
  action_items: {
    id: string;
    household_id: string;
    owner_member_id: string;
    text: string;
    due_on: string | null;
    added_at: Date;
  };
  action_item_completions: {
    household_id: string;
    action_item_id: string;
    done_at: Date;
  };
  action_item_owners: {
    household_id: string;
    action_item_id: string;
    owner_member_id: string;
  };
  reminders: {
    id: string;
    household_id: string;
    key: string;
    member_ids: JSONColumnType<string[], string, string>;
    due_at: Date;
    title: string;
    body: string;
    opens: JSONColumnType<object | null, string | null, string | null>;
    sends_once_until: Date | null;
    sent_at: Date | null;
  };
  device_tokens: {
    token: string;
    household_id: string;
    member_id: string;
    registered_at: Date;
  };
  push_receipts: {
    receipt_id: string;
    token: string;
    member_id: string;
    registered_at: Date;
    sent_at: Date;
  };
  request_windows: {
    key_hash: string;
    requests: number;
    resets_at: Date;
  };
};

export type DatabaseTimeLimits = {
  readonly connectMs: number;
  readonly statementMs: number;
  readonly answerMs: number;
};

export const DATABASE_TIME_LIMITS: DatabaseTimeLimits = {
  connectMs: 5_000,
  statementMs: 10_000,
  answerMs: 12_000,
};

const hitAnswerLimit = (error: unknown) => error instanceof Error && error.message === "Query read timeout";

const closingWhatStoppedAnswering = (pool: pg.Pool): PostgresPool => ({
  options: pool.options,
  end: () => pool.end(),
  connect: async () => {
    const client = await pool.connect();
    const typedForKysely: PostgresPoolClient = client;
    let stoppedAnswering = false;
    function query<Row>(sql: string, parameters: readonly unknown[]): Promise<PostgresQueryResult<Row>>;
    function query<Row>(cursor: PostgresCursor<Row>): PostgresCursor<Row>;
    function query<Row>(statement: string | PostgresCursor<Row>, parameters: readonly unknown[] = []) {
      if (typeof statement !== "string") return typedForKysely.query(statement);
      return typedForKysely.query<Row>(statement, parameters).catch((error: unknown) => {
        stoppedAnswering ||= hitAnswerLimit(error);
        throw error;
      });
    }
    return { query, release: () => client.release(stoppedAnswering) };
  },
});

export type ReportConnectionLost = (error: unknown) => void;

const logConnectionLost: ReportConnectionLost = (error) =>
  console.error(`Database connection lost (${describeWithoutMessage(error)})`);

// Node ends the process on an "error" event nobody listens for. pg-pool listens only while a client is idle,
// so each client needs a listener that stays. pg can emit twice for one loss, so each is reported once.
const reportingEachLossOnce = (pool: pg.Pool, report: ReportConnectionLost) => {
  const lost = new WeakSet<pg.ClientBase>();
  const reportOnce = (error: unknown, client: pg.ClientBase) => {
    if (lost.has(client)) return;
    lost.add(client);
    report(error);
  };
  pool.on("error", reportOnce);
  pool.on("connect", (client) => client.on("error", (error) => reportOnce(error, client)));
  return pool;
};

export type DatabaseConnection =
  | { readonly kind: "url"; readonly url: string }
  | {
      readonly kind: "verified-tls";
      readonly host: string;
      readonly port: number;
      readonly name: string;
      readonly user: string;
      readonly password: string;
      readonly caCertificates: string;
    };

export const OLDEST_TLS_VERSION = "TLSv1.3";

const poolConfigFor = (database: DatabaseConnection): pg.PoolConfig => {
  if (database.kind === "url") return { connectionString: database.url };
  const { host, port, name, user, password, caCertificates } = database;
  // Left to Node's defaults, NODE_TLS_REJECT_UNAUTHORIZED=0 in the environment turns verification off, and NODE_OPTIONS can allow older TLS versions.
  const ssl: pg.PoolConfig["ssl"] = { ca: caCertificates, rejectUnauthorized: true, minVersion: OLDEST_TLS_VERSION };
  return { host, port, database: name, user, password, ssl };
};

export const connectDatabase = (
  database: DatabaseConnection,
  {
    limits = DATABASE_TIME_LIMITS,
    reportConnectionLost = logConnectionLost,
  }: { readonly limits?: DatabaseTimeLimits; readonly reportConnectionLost?: ReportConnectionLost } = {},
) => {
  const pool = new pg.Pool({
    ...poolConfigFor(database),
    connectionTimeoutMillis: limits.connectMs,
    statement_timeout: limits.statementMs,
    query_timeout: limits.answerMs,
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: closingWhatStoppedAnswering(reportingEachLossOnce(pool, reportConnectionLost)) }),
  });
};

export const migrations: Record<string, Migration> = {
  "0001-couples": initialSchema,
  "0002-sign-in": signIn,
  "202611011200-households": households,
  "202611201200-meeting-schedule-and-meetings": meetingScheduleAndMeetings,
  "202611201206-topics": topics,
  "202611211147-reminders": reminders,
  "202611211150-important-dates": importantDates,
  "202611211415-meeting-consent": meetingConsent,
  "202611211600-household-time-zone": householdTimeZone,
  "202611211610-invite-time-zone": inviteTimeZone,
  "202611211620-rule-without-time-zone": ruleWithoutTimeZone,
  "202611211830-device-tokens": deviceTokens,
  "202611211845-push-receipts": pushReceipts,
  "202611240450-important-date-lead-time": importantDateLeadTime,
  "202611241000-remembered-reminder-sends": rememberedReminderSends,
  "202611241200-meeting-audio-version": meetingAudioVersion,
  "202611291200-push-receipt-registration": pushReceiptRegistration,
  "202611291210-sent-reminders-index": sentRemindersIndex,
  "202611301200-summaries": summaries,
  "202611301210-meeting-failure-reason": meetingFailureReason,
  "202612201800-transcription-unavailable": transcriptionUnavailable,
  "202612201810-meeting-processing-lease": meetingProcessingLease,
  "202612201830-meetings-unfinished-processing-index": meetingsUnfinishedProcessingIndex,
  "202612201840-meeting-processing-attempts": meetingProcessingAttempts,
  "202612211200-reminder-opens": reminderOpens,
  "202612222110-action-items": actionItems,
  "202612222113-action-item-completions": actionItemCompletions,
  "202612231828-action-item-owners": actionItemOwners,
  "202612232145-household-invites": householdInvites,
  "202612241330-waiting-joins": waitingJoins,
  "202612261500-meeting-upload-slots": meetingUploadSlots,
  "202612261800-meeting-upload-slot-numbers": meetingUploadSlotNumbers,
  "202612261810-no-meeting-audio-version": noMeetingAudioVersion,
  "202612262000-meeting-recording-discarded": meetingRecordingDiscarded,
  "202612262100-meeting-started-on": meetingStartedOn,
  "202612262200-meeting-upload-recording-number": meetingUploadRecordingNumber,
  "202612271615-topic-private-since": topicPrivateSince,
  "202612291200-request-windows": requestWindows,
  "202612291300-household-closed-to-joiners": householdClosedToJoiners,
  "202612310149-member-love-languages": memberLoveLanguages,
  "202612311600-meeting-reveals": meetingReveals,
};

export const makeMigrator = (
  db: Kysely<Database>,
  available: Record<string, Migration> = migrations,
) =>
  new Migrator({
    db,
    provider: { getMigrations: async () => available },
    allowUnorderedMigrations: true,
  });

export const migrateToLatest = async (db: Kysely<Database>) => {
  const { error } = await makeMigrator(db).migrateToLatest();
  if (error) throw error;
};
