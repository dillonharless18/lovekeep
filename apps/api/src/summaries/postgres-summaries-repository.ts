import { ActionItemView, DecisionView, err, HouseholdId, MeetingId, MemoryView, ok, Transcript } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

const StoredItems = z.strictObject({
  decisions: z.array(DecisionView).readonly(),
  actionItems: z.array(ActionItemView).readonly(),
  memories: z.array(MemoryView).readonly(),
});

const toSummary = (row: Selectable<Database["summaries"]>): MeetingSummary => ({
  householdId: HouseholdId.parse(row.household_id),
  meetingId: MeetingId.parse(row.meeting_id),
  summarizedAt: row.summarized_at,
  transcript: Transcript.parse(row.transcript),
  ...StoredItems.parse(row.items),
});

export const makePostgresSummariesRepository = (db: Kysely<Database>): SummariesRepository => ({
  save: async ({ householdId, meetingId, summarizedAt, transcript, decisions, actionItems, memories }) => {
    try {
      await db
        .insertInto("summaries")
        .values({
          meeting_id: meetingId,
          household_id: householdId,
          summarized_at: summarizedAt,
          transcript: JSON.stringify(transcript),
          items: JSON.stringify({ decisions, actionItems, memories }),
        })
        .onConflict((conflict) => conflict.column("meeting_id").doNothing())
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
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

  deleteFor: async (householdId) => {
    await db.deleteFrom("summaries").where("household_id", "=", householdId).execute();
  },
});
