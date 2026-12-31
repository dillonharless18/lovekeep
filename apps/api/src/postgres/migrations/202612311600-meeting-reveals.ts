import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("meeting_reveals")
    .addColumn("meeting_id", "uuid", (column) => column.notNull().references("meetings.id").onDelete("cascade"))
    .addColumn("household_id", "uuid", (column) => column.notNull().references("households.id").onDelete("cascade"))
    .addColumn("member_id", "uuid", (column) => column.notNull().references("members.id").onDelete("cascade"))
    .addColumn("given_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("meeting_reveals_pkey", ["meeting_id", "member_id"])
    .execute();
  await db.schema.createIndex("meeting_reveals_household_member_idx").on("meeting_reveals").columns(["household_id", "member_id"]).execute();
  await sql`insert into meeting_reveals (meeting_id, household_id, member_id, given_at)
    select meetings.id, meetings.household_id, members.id, (meetings.consent ->> 'givenAt')::timestamptz
    from meetings
    join members on members.household_id = meetings.household_id and members.id::text = meetings.consent ->> 'recordingMemberId'
    where meetings.consent is not null`.execute(db);
  await sql`insert into meeting_reveals (meeting_id, household_id, member_id, given_at)
    select meetings.id, meetings.household_id, members.id, (meetings.consent ->> 'givenAt')::timestamptz
    from meetings
    join members on members.household_id = meetings.household_id and members.identity_subject is null
    where meetings.consent is not null
    on conflict do nothing`.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("meeting_reveals").execute();
};
