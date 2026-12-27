import { err, HouseholdId, MeetingId, ok, SummaryItems, Transcript } from "@lovekeep/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

const toSummary = (row: Selectable<Database["summaries"]>): MeetingSummary => ({
  householdId: HouseholdId.parse(row.household_id),
  meetingId: MeetingId.parse(row.meeting_id),
  summarizedAt: row.summarized_at,
  transcript: Transcript.parse(row.transcript),
  ...SummaryItems.parse(row.items),
});

export const makePostgresSummariesRepository = (db: Kysely<Database>): SummariesRepository => ({
  save: async ({ householdId, meetingId, summarizedAt, transcript, decisions, actionItems, memories }, lease) => {
    try {
      const inserted = await sql`
        insert into summaries (meeting_id, household_id, summarized_at, transcript, items)
        select id, household_id, ${summarizedAt}::timestamptz, ${JSON.stringify(transcript)}::jsonb,
          ${JSON.stringify({ decisions, actionItems, memories })}::jsonb
        from meetings
        where household_id = ${householdId} and id = ${meetingId}
          and status = 'processing' and processing_lease_until = ${lease.until}
        for share
        on conflict (meeting_id) do nothing`.execute(db);
      if ((inserted.numAffectedRows ?? 0n) > 0n) return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
    const kept = await db.selectFrom("summaries").select("meeting_id").where("meeting_id", "=", meetingId).executeTakeFirst();
    if (kept) return ok(undefined);
    const meeting = await db
      .selectFrom("meetings")
      .select("id")
      .where("household_id", "=", householdId)
      .where("id", "=", meetingId)
      .executeTakeFirst();
    return err(meeting ? "lease-lost" : "household-gone");
  },

  find: async (householdId, meetingId) => {
    const row = await db
      .selectFrom("summaries")
      .selectAll()
      .where("household_id", "=", householdId)
      .where("meeting_id", "=", meetingId)
      .executeTakeFirst();
    return row ? toSummary(row) : undefined;
  },

  allFor: async (householdId) =>
    (
      await db
        .selectFrom("summaries")
        .selectAll()
        .where("household_id", "=", householdId)
        .orderBy("summarized_at")
        .execute()
    ).map(toSummary),

  actionItemsFor: async (householdId) => {
    const rows = await db
      .selectFrom("summaries")
      .innerJoin("meetings", "meetings.id", "summaries.meeting_id")
      .select(["meetings.id", "meetings.started_at", sql<unknown>`summaries.items -> 'actionItems'`.as("action_items")])
      .where("summaries.household_id", "=", householdId)
      .where("meetings.status", "=", "summarized")
      .execute();
    return rows.map((row) => ({
      meetingId: MeetingId.parse(row.id),
      startedAt: row.started_at,
      actionItems: SummaryItems.shape.actionItems.parse(row.action_items),
    }));
  },

  deleteFor: async (householdId) => {
    await db.deleteFrom("summaries").where("household_id", "=", householdId).execute();
  },
});
