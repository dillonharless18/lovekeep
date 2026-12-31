import { HouseholdId, LoveLanguage, MeetingId, MemberId, TimeZone, toMeetingScheduleView } from "@lovekeep/shared";
import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makePostgresHouseholdInvitesRepository } from "../households/postgres-household-invites-repository";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { decideRecordingDiscard, uploadSlotOf } from "../meetings/core";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { alexAndSam, alexId, alexIdentity, samId } from "../testing/households";
import { toTopicInbox } from "../topics/core";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { invitesFor } from "../scheduling/core";
import { makePostgresMeetingSchedulesRepository } from "../scheduling/postgres-meeting-schedules-repository";
import { connectDatabase, makeMigrator, migrateToLatest, migrations, type Database } from "./database";
import { revealedAt } from "../testing/meetings";

const freshDatabases = makeFreshDatabases();
const opened: Kysely<Database>[] = [];

afterAll(async () => {
  await Promise.all([freshDatabases.closeAll(), ...opened.map((db) => db.destroy())]);
});

const freshDatabase = async () => (await freshDatabases.create()).db;

const migrateTo = async (db: Kysely<Database>, name: string) => {
  const { error } = await makeMigrator(db).migrateTo(name);
  if (error) throw error;
};

const tableExists = async (db: Kysely<Database>, table: string) => {
  const { rows } = await sql<{ found: string | null }>`select to_regclass(${table}) as found`.execute(db);
  return rows[0]?.found !== null;
};

describe("migration 0002-sign-in", () => {
  it("upgrades a database that already holds Couples from the walking skeleton", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "0001-couples");
    await sql`insert into couples (id) values ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f')`.execute(db);
    await sql`insert into members (couple_id, position, name) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex'),
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam')`.execute(db);

    await migrateTo(db, "0002-sign-in");

    const couples = await sql<{ language: string }>`select language from couples`.execute(db);
    const members = await sql<{
      id: string;
      name: string;
      email: string | null;
      identity_provider: string | null;
    }>`select id, name, email, identity_provider from members order by position`.execute(db);
    expect(couples.rows.map(({ language }) => language)).toEqual(["en"]);
    expect(members.rows.map(({ name, email, identity_provider }) => ({ name, email, identity_provider })))
      .toEqual([
        { name: "Alex", email: null, identity_provider: null },
        { name: "Sam", email: null, identity_provider: null },
      ]);
    expect(new Set(members.rows.map(({ id }) => id)).size).toBe(2);
  });
});

describe("migration 202611011200-households", () => {
  it("keeps every Couple and Member from ticket 02 as a Household", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "0002-sign-in");
    await sql`insert into couples (id, language) values ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 'en')`.execute(db);
    await sql`insert into members (id, couple_id, position, name, email, identity_provider, identity_subject) values
      ('5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex', null, 'apple', 'apple-alex'),
      ('6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam', 'sam@example.com', null, null)`.execute(db);

    await migrateToLatest(db);

    expect(
      await makePostgresHouseholdsRepository(db).findByIdentity({ provider: "apple", subject: "apple-alex" }),
    ).toEqual({
      id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      language: "en",
      timeZone: "UTC",
      members: [
        {
          id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
          name: "Alex",
          identity: { provider: "apple", subject: "apple-alex" },
        },
        {
          id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
          name: "Sam",
          email: "sam@example.com",
        },
      ],
    });
    expect(await tableExists(db, "couples")).toBe(false);
  });
});

describe("migration 202611211600-household-time-zone", () => {
  it("gives each Household its Meeting Schedule's zone, and UTC to one with no schedule", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211150-important-dates");
    await sql`insert into households (id, language) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 'en'),
      ('4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 'en')`.execute(db);
    await sql`insert into members (id, household_id, position, name, identity_provider, identity_subject) values
      ('5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 0, 'Alex', 'apple', 'apple-alex'),
      ('6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e', '3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', 1, 'Sam', null, null),
      ('8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a', '4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 0, 'Jordan', 'apple', 'apple-jordan'),
      ('9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b', '4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a', 1, 'Riley', null, null)`.execute(db);
    const rule = {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
      timeZone: "Europe/London",
      firstOn: "2026-11-24",
    };
    await sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date) values
      ('3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f', ${JSON.stringify(rule)}, '[]', 0, '[]', true)`.execute(db);

    await migrateToLatest(db);

    const households = makePostgresHouseholdsRepository(db);
    expect((await households.findByIdentity({ provider: "apple", subject: "apple-alex" }))?.timeZone).toBe(
      "Europe/London",
    );
    expect((await households.findByIdentity({ provider: "apple", subject: "apple-jordan" }))?.timeZone).toBe("UTC");
  });

  it("refuses a Household without a zone, and going down takes the zone away again", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211600-household-time-zone");
    const withoutAZone = sql`insert into households (id, language) values ('1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', 'en')`;

    await expect(withoutAZone.execute(db)).rejects.toThrow('null value in column "time_zone"');

    await migrateTo(db, "202611211150-important-dates");
    await expect(withoutAZone.execute(db)).resolves.toBeDefined();
  });
});

describe("migration 202611211610-invite-time-zone", () => {
  const now = new Date("2026-11-20T17:00:00Z");
  const everyOtherTuesday = {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
    firstOn: "2026-11-24",
  };
  const householdsBeforeTheMove = [
    { n: 1, timeZone: "America/New_York", ruleZone: "Europe/London", firstStartsAt: "2026-11-24T19:00:00.000Z" },
    { n: 2, timeZone: "UTC", ruleZone: "America/New_York", firstStartsAt: "2026-11-25T00:00:00.000Z" },
    { n: 3, timeZone: "Asia/Saigon", ruleZone: "Asia/Saigon", firstStartsAt: "2026-11-24T12:00:00.000Z" },
    { n: 4, timeZone: "Asia/Tokyo", ruleZone: undefined, firstStartsAt: undefined },
  ] as const;
  const idOf = (n: number, kind: "household" | "member" | "partner") =>
    `${{ household: "1", member: "2", partner: "3" }[kind]}0000000-0000-4000-8000-00000000000${n}`;
  const identityOf = (n: number) => ({ provider: "apple", subject: `apple-h${n}` }) as const;

  const insertRowsShapedBeforeTheMove = async (db: Kysely<Database>) => {
    for (const { n, timeZone, ruleZone } of householdsBeforeTheMove) {
      await sql`insert into households (id, language, time_zone) values (${idOf(n, "household")}, 'en', ${timeZone})`.execute(db);
      await sql`insert into members (id, household_id, position, name, email, identity_provider, identity_subject) values
        (${idOf(n, "member")}, ${idOf(n, "household")}, 0, 'Alex', 'alex@example.com', 'apple', ${identityOf(n).subject}),
        (${idOf(n, "partner")}, ${idOf(n, "household")}, 1, 'Sam', 'sam@example.com', null, null)`.execute(db);
      if (ruleZone === undefined) continue;
      const holders = [
        { address: "alex@example.com", name: "Alex" },
        { address: "sam@example.com", name: "Sam" },
      ];
      await sql`insert into meeting_schedules
        (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date) values
        (${idOf(n, "household")}, ${JSON.stringify({ ...everyOtherTuesday, timeZone: ruleZone })}, '[]', 2,
         ${JSON.stringify(holders)}, true)`.execute(db);
    }
  };

  it("keeps every existing schedule's Meetings and invite where they were", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211600-household-time-zone");
    await insertRowsShapedBeforeTheMove(db);

    await migrateToLatest(db);

    const households = makePostgresHouseholdsRepository(db);
    const schedules = makePostgresMeetingSchedulesRepository(db);
    for (const { n, ruleZone, firstStartsAt } of householdsBeforeTheMove) {
      const household = await households.findByIdentity(identityOf(n));
      if (!household) throw new Error(`Household ${n} wasn't read back`);
      const schedule = await schedules.find(household.id);
      if (ruleZone === undefined) {
        expect(household.timeZone).toBe("Asia/Tokyo");
        expect(schedule).toBeUndefined();
        continue;
      }
      if (!schedule) throw new Error(`Household ${n}'s schedule wasn't read back`);
      expect(household.timeZone).toBe(TimeZone.parse(ruleZone));
      expect(schedule.invite.timeZone).toBe(household.timeZone);
      expect(toMeetingScheduleView(schedule.recurrence, household.timeZone, now).upcoming[0]?.startsAt).toBe(firstStartsAt);
      const plan = invitesFor({ household, existing: schedule, recurrence: schedule.recurrence, now });
      expect(plan.request).toBeUndefined();
      expect(plan.cancel).toBeUndefined();
    }
  });

  it("refuses a schedule without an invite zone, and going down takes the column away again", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211610-invite-time-zone");
    await sql`insert into households (id, language, time_zone) values (${idOf(1, "household")}, 'en', 'UTC')`.execute(db);
    const withoutAZone = sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date) values
      (${idOf(1, "household")}, ${JSON.stringify({ ...everyOtherTuesday, timeZone: "UTC" })}, '[]', 0, '[]', false)`;

    await expect(withoutAZone.execute(db)).rejects.toThrow('null value in column "invite_time_zone"');

    await migrateTo(db, "202611211600-household-time-zone");
    await expect(withoutAZone.execute(db)).resolves.toBeDefined();
  });
});

describe("migration 202611211620-rule-without-time-zone", () => {
  it("takes the zone out of each stored rule, passing over a rule that has none", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211610-invite-time-zone");
    const withAZone = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const withoutOne = "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a";
    await sql`insert into households (id, language, time_zone) values
      (${withAZone}, 'en', 'Europe/London'), (${withoutOne}, 'en', 'Asia/Tokyo')`.execute(db);
    const rule = {
      cadence: { kind: "monthly", week: "last", weekday: "friday" },
      time: "08:15",
      firstOn: "2026-11-27",
      lastStartedOn: "2026-10-30",
    };
    await sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date, invite_time_zone) values
      (${withAZone}, ${JSON.stringify({ ...rule, timeZone: "Europe/London" })}, '[]', 1, '[]', true, 'Europe/London'),
      (${withoutOne}, ${JSON.stringify(rule)}, '[]', 1, '[]', true, 'Asia/Tokyo')`.execute(db);

    await migrateToLatest(db);

    const { rows } = await sql<{ household_id: string; rule: object; invite_time_zone: string }>`
      select household_id, rule, invite_time_zone from meeting_schedules order by household_id`.execute(db);
    expect(rows).toEqual([
      { household_id: withAZone, rule, invite_time_zone: "Europe/London" },
      { household_id: withoutOne, rule, invite_time_zone: "Asia/Tokyo" },
    ]);
  });

  it("going down puts each Household's own zone back in its rule, over the old zone left by a change that never went out", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611211620-rule-without-time-zone");
    const inLondon = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const movedToTokyo = "4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a";
    await sql`insert into households (id, language, time_zone) values
      (${inLondon}, 'en', 'Europe/London'), (${movedToTokyo}, 'en', 'Asia/Tokyo')`.execute(db);
    const rule = { cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" }, time: "19:00", firstOn: "2026-11-24" };
    const holdingTheOldZone = { ...rule, timeZone: "America/New_York" };
    await sql`insert into meeting_schedules
      (household_id, rule, changes, invite_sequence, invite_holders, invite_up_to_date, invite_time_zone) values
      (${inLondon}, ${JSON.stringify(rule)}, '[]', 1, '[]', true, 'Europe/London'),
      (${movedToTokyo}, ${JSON.stringify(holdingTheOldZone)}, '[]', 1, '[]', false, 'America/New_York')`.execute(db);

    await migrateTo(db, "202611211610-invite-time-zone");

    const { rows } = await sql<{ household_id: string; rule: object }>`
      select household_id, rule from meeting_schedules order by household_id`.execute(db);
    expect(rows).toEqual([
      { household_id: inLondon, rule: { ...rule, timeZone: "Europe/London" } },
      { household_id: movedToTokyo, rule: { ...rule, timeZone: "Asia/Tokyo" } },
    ]);
  });
});

describe("migration 202611291200-push-receipt-registration", () => {
  it("gives each awaited receipt its Device's registration, dropping one whose Device registered after the send less the assumed skew", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202611241200-meeting-audio-version");
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const alex = "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const sentAt = "2026-11-21T17:00:00Z";
    const assumedClockSkewBeforeTheSend = "2026-11-21T16:55:00Z";
    const withinTheSkew = "2026-11-21T16:58:00Z";
    const registrations = [
      ["phone", "2026-11-21T12:00:00Z"],
      ["watch", assumedClockSkewBeforeTheSend],
      ["laptop", withinTheSkew],
      ["tablet", "2026-11-21T18:00:00Z"],
    ] as const;
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into members (id, household_id, position, name, identity_provider, identity_subject) values
      (${alex}, ${alexAndSams}, 0, 'Alex', 'apple', 'apple-alex')`.execute(db);
    for (const [device, registeredAt] of registrations) {
      const token = `ExponentPushToken[alexs-${device}]`;
      await sql`insert into device_tokens (token, household_id, member_id, registered_at)
        values (${token}, ${alexAndSams}, ${alex}, ${registeredAt})`.execute(db);
      await sql`insert into push_receipts (receipt_id, token, member_id, sent_at)
        values (${`receipt-${device}`}, ${token}, ${alex}, ${sentAt})`.execute(db);
    }

    await migrateTo(db, "202611291200-push-receipt-registration");

    const { rows } = await sql<{ receipt_id: string; registered_at: Date }>`
      select receipt_id, registered_at from push_receipts order by receipt_id`.execute(db);
    expect(rows).toEqual([
      { receipt_id: "receipt-phone", registered_at: new Date("2026-11-21T12:00:00Z") },
      { receipt_id: "receipt-watch", registered_at: new Date(assumedClockSkewBeforeTheSend) },
    ]);
  });

  it("going down takes the registration away again, and coming back up gives it again", async () => {
    const db = await freshDatabase();
    const columns = async () =>
      (
        await sql<{ column_name: string }>`
          select column_name from information_schema.columns where table_name = 'push_receipts' and column_name = 'registered_at'`.execute(db)
      ).rows.length;

    await migrateTo(db, "202611291200-push-receipt-registration");
    await migrateTo(db, "202611241200-meeting-audio-version");
    const afterDown = await columns();
    await migrateTo(db, "202611291200-push-receipt-registration");

    expect(afterDown).toBe(0);
    expect(await columns()).toBe(1);
  });
});

describe("migration 202611291210-sent-reminders-index", () => {
  it("indexes sent reminders by when their key may be sent again, and takes the index away going down", async () => {
    const db = await freshDatabase();
    const definitions = async () =>
      (
        await sql<{ indexdef: string }>`select indexdef from pg_indexes where indexname = 'reminders_sent_sends_once_until'`.execute(db)
      ).rows.map(({ indexdef }) => indexdef);

    await migrateTo(db, "202611291210-sent-reminders-index");
    const created = await definitions();
    await migrateTo(db, "202611291200-push-receipt-registration");
    const afterDown = await definitions();
    await migrateTo(db, "202611291210-sent-reminders-index");

    expect(created).toEqual([expect.stringContaining("(sends_once_until) WHERE (sent_at IS NOT NULL)")]);
    expect(afterDown).toEqual([]);
    expect(await definitions()).toEqual(created);
  });
});

describe("migration 202612201800-transcription-unavailable", () => {
  it("going down counts a Meeting failed as transcription-unavailable as transcription-failed, and refuses the new reason again", async () => {
    const db = await freshDatabase();
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const failedMeeting = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const failWith = (id: string, reason: string) =>
      sql`insert into meetings (id, household_id, status, started_at, failure_reason)
        values (${id}, ${alexAndSams}, 'failed', '2026-11-20T17:00:00Z', ${reason})`.execute(db);
    await migrateTo(db, "202612201800-transcription-unavailable");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await failWith(failedMeeting, "transcription-unavailable");

    await migrateTo(db, "202611301210-meeting-failure-reason");

    const { rows } = await sql<{ failure_reason: string }>`select failure_reason from meetings`.execute(db);
    expect(rows).toEqual([{ failure_reason: "transcription-failed" }]);
    await expect(failWith("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e", "transcription-unavailable")).rejects.toThrow(
      /meetings_failure_reason_check/,
    );
  });
});

describe("migration 202612201830-meetings-unfinished-processing-index", () => {
  it("indexes Meetings uploaded or processing by when they started, and takes the index away going down", async () => {
    const db = await freshDatabase();
    const definitions = async () =>
      (
        await sql<{ indexdef: string }>`select indexdef from pg_indexes where indexname = 'meetings_unfinished_processing_idx'`.execute(db)
      ).rows.map(({ indexdef }) => indexdef);

    await migrateTo(db, "202612201830-meetings-unfinished-processing-index");
    const created = await definitions();
    await migrateTo(db, "202612201810-meeting-processing-lease");
    const afterDown = await definitions();

    expect(created).toEqual([expect.stringMatching(/\(started_at\) WHERE \(status = ANY \(ARRAY\['uploaded'::text, 'processing'::text\]\)\)/)]);
    expect(afterDown).toEqual([]);
  });
});

describe("migration 202612201840-meeting-processing-attempts", () => {
  it("going down counts a Meeting given up on as transcription-failed and takes the attempts away", async () => {
    const db = await freshDatabase();
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    await migrateTo(db, "202612201840-meeting-processing-attempts");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into meetings (id, household_id, status, started_at, failure_reason, processing_attempts)
      values ('7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', ${alexAndSams}, 'failed', '2026-11-20T17:00:00Z', 'too-many-attempts', 4)`.execute(db);

    await migrateTo(db, "202612201830-meetings-unfinished-processing-index");

    const { rows } = await sql<Record<string, unknown>>`select failure_reason from meetings`.execute(db);
    const attemptsColumns = await sql`
      select 1 from information_schema.columns where table_name = 'meetings' and column_name = 'processing_attempts'`.execute(db);
    expect(rows).toEqual([{ failure_reason: "transcription-failed" }]);
    expect(attemptsColumns.rows).toEqual([]);
  });
});

describe("migration 202612231828-action-item-owners", () => {
  it("adds the table beside the completions already stored, and going down takes only it away", async () => {
    const db = await freshDatabase();
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const alex = "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const lookAtCabins = "2a000000-0000-4000-8000-000000000001";
    const completions = async () =>
      (await sql<{ action_item_id: string }>`select action_item_id from action_item_completions`.execute(db)).rows;
    await migrateTo(db, "202612222113-action-item-completions");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into members (id, household_id, position, name) values (${alex}, ${alexAndSams}, 0, 'Alex')`.execute(db);
    await sql`insert into action_item_completions (household_id, action_item_id, done_at)
      values (${alexAndSams}, ${lookAtCabins}, '2026-11-21T17:00:00Z')`.execute(db);

    await migrateTo(db, "202612231828-action-item-owners");
    await sql`insert into action_item_owners (household_id, action_item_id, owner_member_id)
      values (${alexAndSams}, ${lookAtCabins}, ${alex})`.execute(db);
    expect(await completions()).toEqual([{ action_item_id: lookAtCabins }]);

    await migrateTo(db, "202612222113-action-item-completions");
    expect(await tableExists(db, "action_item_owners")).toBe(false);
    expect(await completions()).toEqual([{ action_item_id: lookAtCabins }]);

    await migrateTo(db, "202612231828-action-item-owners");
    expect(await tableExists(db, "action_item_owners")).toBe(true);
  });
});

describe("migration 202612241330-waiting-joins", () => {
  it("leaves an invite made before it with nobody waiting, and going down keeps the invite", async () => {
    const db = await freshDatabase();
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const sam = "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e";
    const codeHashes = async () =>
      (await sql<{ code_hash: string }>`select code_hash from household_invites`.execute(db)).rows;
    await migrateTo(db, "202612232145-household-invites");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into members (id, household_id, position, name) values (${sam}, ${alexAndSams}, 1, 'Sam')`.execute(db);
    await sql`insert into household_invites (household_id, member_id, code_hash, expires_at)
      values (${alexAndSams}, ${sam}, 'hash', '2026-12-30T18:00:00Z')`.execute(db);

    await migrateTo(db, "202612241330-waiting-joins");
    const invite = await makePostgresHouseholdInvitesRepository(db).findByHousehold(HouseholdId.parse(alexAndSams));
    expect(invite).toEqual({ householdId: alexAndSams, memberId: sam, expiresAt: new Date("2026-12-30T18:00:00Z") });
    await sql`update household_invites set waiting_join_id = gen_random_uuid(),
      joiner_provider = 'google', joiner_subject = 'google-sam', redeemed_at = now()`.execute(db);

    await migrateTo(db, "202612232145-household-invites");
    expect(await codeHashes()).toEqual([{ code_hash: "hash" }]);
  });

  it("going down takes away every column and constraint it added", async () => {
    const db = await freshDatabase();
    const shapeOfInvites = async () => {
      const { rows } = await sql<{ name: string }>`
        select column_name::text as name from information_schema.columns where table_name = 'household_invites'
        union all
        select conname::text from pg_constraint where conrelid = 'household_invites'::regclass
        order by name`.execute(db);
      return rows.map(({ name }) => name);
    };
    await migrateTo(db, "202612232145-household-invites");
    const before = await shapeOfInvites();
    await migrateTo(db, "202612241330-waiting-joins");
    expect(await shapeOfInvites()).toHaveLength(before.length + 6);

    await migrateTo(db, "202612232145-household-invites");

    expect(await shapeOfInvites()).toEqual(before);
  });

  it("refuses a waiting join with any part missing", async () => {
    const db = await freshDatabase();
    await migrateToLatest(db);
    const householdsRepository = makePostgresHouseholdsRepository(db);
    await householdsRepository.create(alexAndSam);
    const waitingJoin = {
      waiting_join_id: "00000000-0000-4000-8000-000000000001",
      joiner_provider: "google",
      joiner_subject: "google-sam",
      redeemed_at: new Date("2026-12-24T18:00:00Z"),
    };
    const nobodyWaiting = { waiting_join_id: null, joiner_provider: null, joiner_subject: null, redeemed_at: null };
    const parts = ["waiting_join_id", "joiner_provider", "joiner_subject", "redeemed_at"] as const;
    const store = (columns: Partial<typeof waitingJoin | typeof nobodyWaiting>) =>
      db.updateTable("household_invites").set(columns).execute();
    await db
      .insertInto("household_invites")
      .values({
        household_id: alexAndSam.id,
        member_id: samId,
        code_hash: "hash",
        expires_at: new Date("2026-12-30T18:00:00Z"),
        ...nobodyWaiting,
      })
      .execute();
    const incomplete = { constraint: "household_invites_waiting_join_complete" };

    for (const part of parts) {
      await expect(store({ ...nobodyWaiting, [part]: waitingJoin[part] })).rejects.toMatchObject(incomplete);
      await expect(store({ ...waitingJoin, [part]: null })).rejects.toMatchObject(incomplete);
    }
    await store(waitingJoin);
  });
});

describe("migration 202612261500-meeting-upload-slots", () => {
  it("leaves a stuck Meeting in progress for the next start to end, and going down turns an ended one failed", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const stuck = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const startedAt = new Date("2026-11-20T17:00:00Z");
    await migrateTo(db, "202612241330-waiting-joins");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into meetings (id, household_id, status, started_at)
      values (${stuck}, ${alexAndSams}, 'in-progress', ${startedAt})`.execute(db);

    await migrateTo(db, "202612261500-meeting-upload-slots");

    const meetings = makePostgresMeetingsRepository(db);
    expect(await meetings.allFor(alexAndSams)).toEqual([
      { id: stuck, householdId: alexAndSams, status: "in-progress", startedAt },
    ]);
    await meetings.end(alexAndSams, MeetingId.parse(stuck), new Date("2026-11-20T20:00:00Z"));

    await migrateTo(db, "202612241330-waiting-joins");
    const { rows } = await sql`select status, failure_reason from meetings`.execute(db);
    expect(rows).toEqual([{ status: "failed", failure_reason: "audio-missing" }]);
  });
});

describe("migration 202612261800-meeting-upload-slot-numbers", () => {
  it("keeps every Meeting, its open slot included, and going down fails those whose audio the older code can't find", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const slotUntil = new Date("2026-11-20T20:10:00Z");
    const store = (status: string, failureReason: string | null = null) =>
      sql`insert into meetings (id, household_id, status, started_at, failure_reason, upload_slot_until)
        values (gen_random_uuid(), ${alexAndSams}, ${status}, clock_timestamp(), ${failureReason}, ${status === "in-progress" ? slotUntil : null})`.execute(db);
    await migrateTo(db, "202612261500-meeting-upload-slots");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await store("uploaded");
    await store("in-progress");

    await migrateTo(db, "202612261800-meeting-upload-slot-numbers");

    const [uploaded, underWay] = await makePostgresMeetingsRepository(db).allFor(alexAndSams);
    expect(uploaded).toMatchObject({ status: "uploaded" });
    expect(underWay).toMatchObject({ status: "in-progress", uploadSlotUntil: slotUntil });
    expect(underWay && uploadSlotOf(underWay).slotNumber).toBe(0);
    for (const status of ["uploaded", "processing", "summarized"]) await store(status);
    for (const reason of ["analysis-failed", "audio-empty"]) await store("failed", reason);
    await sql`update meetings set upload_slot_number = 1 where id != ${uploaded?.id}`.execute(db);

    await migrateTo(db, "202612261500-meeting-upload-slots");
    const { rows } = await sql`select status, failure_reason, count(*)::int as meetings from meetings
      group by status, failure_reason order by status, failure_reason`.execute(db);
    expect(rows).toEqual([
      { status: "failed", failure_reason: "audio-empty", meetings: 1 },
      { status: "failed", failure_reason: "audio-missing", meetings: 3 },
      { status: "in-progress", failure_reason: null, meetings: 1 },
      { status: "summarized", failure_reason: null, meetings: 1 },
      { status: "uploaded", failure_reason: null, meetings: 1 },
    ]);
  });
});

describe("migration 202612261810-no-meeting-audio-version", () => {
  it("keeps every Meeting, and going down fails those the older code would look for by their audio's version", async () => {
    const db = await freshDatabase();
    const alexAndSams = "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f";
    const stored = async () =>
      (await sql<{ status: string; failure_reason: string | null }>`select status, failure_reason from meetings order by started_at`.execute(db)).rows;
    await migrateTo(db, "202612261800-meeting-upload-slot-numbers");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    for (const [status, reason] of [["uploaded", null], ["failed", "analysis-failed"], ["summarized", null], ["failed", "audio-empty"], ["in-progress", null]]) {
      await sql`insert into meetings (id, household_id, status, started_at, failure_reason, audio_version)
        values (gen_random_uuid(), ${alexAndSams}, ${status}, clock_timestamp(), ${reason}, 'v1')`.execute(db);
    }
    const before = await stored();

    await migrateTo(db, "202612261810-no-meeting-audio-version");
    expect(await stored()).toEqual(before);

    await migrateTo(db, "202612261800-meeting-upload-slot-numbers");
    const lost = { status: "failed", failure_reason: "audio-missing" };
    expect(await stored()).toEqual([lost, lost, ...before.slice(2)]);
  });
});

describe("migration 202612262000-meeting-recording-discarded", () => {
  it("counts no Meeting already stored as discarded, and going down keeps one that was as ended", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    await migrateTo(db, "202612261810-no-meeting-audio-version");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into meetings (id, household_id, status, started_at) values (gen_random_uuid(), ${alexAndSams}, 'ended', now())`.execute(db);

    await migrateTo(db, "202612262000-meeting-recording-discarded");
    const [ended] = await makePostgresMeetingsRepository(db).allFor(alexAndSams);
    expect(ended?.recordingDiscarded).toBeUndefined();
    await sql`update meetings set recording_discarded = true`.execute(db);

    await migrateTo(db, "202612261810-no-meeting-audio-version");
    expect((await sql`select status from meetings`.execute(db)).rows).toEqual([{ status: "ended" }]);
  });
});

describe("migration 202612262100-meeting-started-on", () => {
  it("keeps a Meeting already in progress, with nobody known to have started it, and loses none going down", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    await migrateTo(db, "202612262000-meeting-recording-discarded");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into meetings (id, household_id, status, started_at) values (gen_random_uuid(), ${alexAndSams}, 'in-progress', now())`.execute(db);

    await migrateTo(db, "202612262100-meeting-started-on");
    const inProgress = await makePostgresMeetingsRepository(db).inProgressFor(alexAndSams);
    expect(inProgress?.status).toBe("in-progress");
    expect(inProgress?.startedOn).toBeUndefined();

    await migrateTo(db, "202612262000-meeting-recording-discarded");
    expect((await sql`select status from meetings`.execute(db)).rows).toEqual([{ status: "in-progress" }]);
  });
});

describe("migration 202612262200-meeting-upload-recording-number", () => {
  it("still takes a discard that names the slot a Meeting under way already had, and loses none going down", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    const consent = JSON.stringify({ givenAt: "2026-11-20T17:01:00.000Z", recordingMemberId: alex, members: [{ id: alex, name: "Alex" }] });
    await migrateTo(db, "202612262100-meeting-started-on");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into meetings (id, household_id, status, started_at, consent, upload_slot_number)
      values (gen_random_uuid(), ${alexAndSams}, 'in-progress', now(), ${consent}, 2)`.execute(db);

    await migrateTo(db, "202612262200-meeting-upload-recording-number");
    const underWay = await makePostgresMeetingsRepository(db).inProgressFor(alexAndSams);
    if (!underWay) throw new Error("The Meeting was lost");
    expect(decideRecordingDiscard(underWay, { memberId: alex }, 2)).toEqual({ kind: "discard" });

    await migrateTo(db, "202612262100-meeting-started-on");
    expect((await sql`select status from meetings`.execute(db)).rows).toEqual([{ status: "in-progress" }]);
  });
});

describe("migration 202612271615-topic-private-since", () => {
  it("keeps who sees each Topic already stored, and going down keeps the private ones private", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    const sam = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
    await migrateTo(db, "202612262200-meeting-upload-recording-number");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into members (id, household_id, position, name) values
      (${alex}, ${alexAndSams}, 0, 'Alex'), (${sam}, ${alexAndSams}, 1, 'Sam')`.execute(db);
    await sql`insert into topics (id, household_id, author_member_id, text, private, position, added_at) values
      (gen_random_uuid(), ${alexAndSams}, ${sam}, 'Daycare costs', false, 0, '2026-11-18T19:00:00Z'),
      (gen_random_uuid(), ${alexAndSams}, ${sam}, 'Added before Consent', true, 1, '2026-11-18T19:00:00Z'),
      (gen_random_uuid(), ${alexAndSams}, ${sam}, 'Added after Consent', true, 2, '2026-11-20T10:15:00Z')`.execute(db);

    await migrateTo(db, "202612271615-topic-private-since");
    const topics = await makePostgresTopicsRepository(db).topicsOf(alexAndSams);
    const alexSees = (revealedUpTo: Date | undefined) =>
      toTopicInbox(topics, { member: alex, identity: alexIdentity, reveals: revealedUpTo ? revealedAt(revealedUpTo) : [] }).topics.map(({ text }) => text);
    expect(alexSees(undefined)).toEqual(["Daycare costs"]);
    expect(alexSees(new Date("2026-11-20T09:30:00.000Z"))).toEqual(["Daycare costs", "Added before Consent"]);
    const stored = sql`select text, private_since from topics order by position`;
    expect((await stored.execute(db)).rows).toEqual([
      { text: "Daycare costs", private_since: null },
      { text: "Added before Consent", private_since: new Date("2026-11-18T19:00:00.000Z") },
      { text: "Added after Consent", private_since: new Date("2026-11-20T10:15:00.000Z") },
    ]);

    await migrateTo(db, "202612262200-meeting-upload-recording-number");
    expect((await sql`select private from topics order by position`.execute(db)).rows).toEqual([
      { private: false },
      { private: true },
      { private: true },
    ]);
  });
});

describe("migration 202612311600-meeting-reveals", () => {
  it("counts each stored Consent as a Reveal by its Recording Member and by anyone unlinked, not a linked partner, and going down takes the table away", async () => {
    const db = await freshDatabase();
    const alexAndSams = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
    const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
    const sam = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
    await migrateTo(db, "202612310149-member-love-languages");
    await sql`insert into households (id, language, time_zone) values (${alexAndSams}, 'en', 'UTC')`.execute(db);
    await sql`insert into members (id, household_id, position, name) values
      (${alex}, ${alexAndSams}, 0, 'Alex'), (${sam}, ${alexAndSams}, 1, 'Sam')`.execute(db);
    await sql`update members set identity_provider = 'apple', identity_subject = 'apple-' || name`.execute(db);
    const consent = JSON.stringify({
      givenAt: "2026-11-20T17:01:00.000Z",
      recordingMemberId: alex,
      members: [{ id: alex, name: "Alex" }, { id: sam, name: "Sam" }],
    });
    await sql`insert into meetings (id, household_id, status, started_at, consent) values
      (gen_random_uuid(), ${alexAndSams}, 'ended', '2026-11-20T17:00:00Z', ${consent}),
      (gen_random_uuid(), ${alexAndSams}, 'ended', '2026-11-27T17:00:00Z', null)`.execute(db);

    const riley = MemberId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f");
    await sql`insert into members (id, household_id, position, name) values (${riley}, ${alexAndSams}, 2, 'Riley')`.execute(db);

    await migrateTo(db, "202612311600-meeting-reveals");
    expect(await makePostgresMeetingsRepository(db).latestRevealsFor(alexAndSams)).toEqual([
      { memberId: alex, givenAt: new Date("2026-11-20T17:01:00.000Z") },
      { memberId: riley, givenAt: new Date("2026-11-20T17:01:00.000Z") },
    ]);

    await migrateTo(db, "202612310149-member-love-languages");
    expect(await tableExists(db, "meeting_reveals")).toBe(false);
  });
});

describe("migration 202612291200-request-windows", () => {
  const tableAndIndex = async (db: Kysely<Database>) => [
    await tableExists(db, "request_windows"),
    await tableExists(db, "request_windows_resets_at_idx"),
  ];

  it("adds the table with its index, and going down takes both away", async () => {
    const db = await freshDatabase();

    await migrateTo(db, "202612291200-request-windows");
    expect(await tableAndIndex(db)).toEqual([true, true]);

    await migrateTo(db, "202612271615-topic-private-since");
    expect(await tableAndIndex(db)).toEqual([false, false]);

    await migrateTo(db, "202612291200-request-windows");
    expect(await tableAndIndex(db)).toEqual([true, true]);
  });
});

describe("migration 202612310149-member-love-languages", () => {
  it("keeps every Member already stored, refuses a choice that isn't valid, and going down removes only the choices", async () => {
    const db = await freshDatabase();
    await migrateTo(db, "202612291300-household-closed-to-joiners");
    await sql`insert into households (id, language, time_zone) values (${alexAndSam.id}, 'en', ${alexAndSam.timeZone})`.execute(db);
    await sql`insert into members (id, household_id, position, name, identity_provider, identity_subject) values
      (${alexId}, ${alexAndSam.id}, 0, 'Alex', ${alexIdentity.provider}, ${alexIdentity.subject}),
      (${samId}, ${alexAndSam.id}, 1, 'Sam', null, null)`.execute(db);

    await migrateTo(db, "202612310149-member-love-languages");
    const households = makePostgresHouseholdsRepository(db);
    expect(await households.findById(alexAndSam.id)).toEqual(alexAndSam);
    await households.setLoveLanguages(alexAndSam, alexIdentity, samId, ["quality-time"]);
    const storeSams = (first: string | null, second: string | null) =>
      sql`update members set first_love_language = ${first}, second_love_language = ${second} where id = ${samId}`.execute(db);
    for (const [refusedBy, first, second] of [
      ["members_first_love_language_known", "cooking", null],
      ["members_second_love_language_known", "quality-time", "cooking"],
      ["members_second_love_language_follows_a_different_first", null, "quality-time"],
      ["members_second_love_language_follows_a_different_first", "quality-time", "quality-time"],
    ] as const) {
      await expect(storeSams(first, second), refusedBy).rejects.toMatchObject({ constraint: refusedBy });
    }
    for (const name of LoveLanguage.options) await storeSams(name, null);

    await migrateTo(db, "202612291300-household-closed-to-joiners");
    const { rows } = await sql<object>`select * from members order by position`.execute(db);
    expect(rows).toMatchObject([{ name: "Alex" }, { name: "Sam" }]);
    expect(Object.keys(rows[0] ?? {}).filter((column) => column.includes("love_language"))).toEqual([]);
  });
});

describe("the migrator", () => {
  const creatingTable = (table: string): Migration => ({
    up: async (db) => {
      await db.schema.createTable(table).addColumn("id", "integer").execute();
    },
  });

  it("applies a migration that lands after a later-named one has already run", async () => {
    const db = await freshDatabase();
    const later = { "209912312359-later-sibling": creatingTable("later_sibling") };
    const earlier = { "209912312358-earlier-sibling": creatingTable("earlier_sibling") };
    const first = await makeMigrator(db, { ...migrations, ...later }).migrateToLatest();
    if (first.error) throw first.error;

    const second = await makeMigrator(db, { ...migrations, ...later, ...earlier }).migrateToLatest();

    expect(second.error).toBeUndefined();
    expect(await tableExists(db, "earlier_sibling")).toBe(true);
  });
});

describe("the database's time limits", () => {
  const stoppedWaiting = /Query read timeout/;
  let url: string;

  beforeAll(async () => {
    ({ url } = await freshDatabases.create());
  });

  const connectWith = (limits: { readonly statementMs: number; readonly answerMs: number }) => {
    const db = connectDatabase({ kind: "url", url }, { limits: { connectMs: 5_000, ...limits } });
    opened.push(db);
    return db;
  };

  it("cancels a statement that runs past its limit", async () => {
    const db = connectWith({ statementMs: 100, answerMs: 5_000 });

    await expect(sql`select pg_sleep(2)`.execute(db)).rejects.toMatchObject({ code: "57014" });
  });

  it("stops waiting for an answer the database doesn't send in time", async () => {
    const db = connectWith({ statementMs: 5_000, answerMs: 100 });

    await expect(sql`select pg_sleep(2)`.execute(db)).rejects.toThrow(stoppedWaiting);
  });

  describe("after a statement stuck behind another session's lock", () => {
    const lockKey = 1;
    const takeTheLock = sql`select pg_advisory_xact_lock(${lockKey})`;
    const whileTheLockIsHeld = (holder: Kysely<Database>, during: () => Promise<void>) =>
      holder.transaction().execute(async (trx) => {
        await takeTheLock.execute(trx);
        await during();
      });
    const connectPatient = () => connectWith({ statementMs: 5_000, answerMs: 5_000 });
    const connectWaitingASecond = () => connectWith({ statementMs: 5_000, answerMs: 1_000 });

    it("answers the next statement after one it stopped waiting for", async () => {
      const db = connectWaitingASecond();

      await whileTheLockIsHeld(connectPatient(), async () => {
        await expect(takeTheLock.execute(db)).rejects.toThrow(stoppedWaiting);

        const { rows } = await sql<{ answer: number }>`select 1 as answer`.execute(db);

        expect(rows).toEqual([{ answer: 1 }]);
      });
    });

    it("keeps a later write out of a transaction it stopped waiting for", async () => {
      const observer = connectPatient();
      await sql`create table answer_limit_writes (wrote text)`.execute(observer);
      const db = connectWaitingASecond();
      await whileTheLockIsHeld(connectPatient(), async () => {
        await expect(
          db.transaction().execute(async (trx) => {
            await sql`insert into answer_limit_writes values ('inside the transaction')`.execute(trx);
            await takeTheLock.execute(trx);
          }),
        ).rejects.toThrow(stoppedWaiting);
      });

      await sql`insert into answer_limit_writes values ('after the transaction')`.execute(db);

      const { rows } = await sql<{ wrote: string }>`select wrote from answer_limit_writes`.execute(observer);
      expect(rows).toEqual([{ wrote: "after the transaction" }]);
    });
  });
});
