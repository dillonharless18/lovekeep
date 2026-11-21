import { err, MemberId, ok, TopicId } from "@kin/shared";
import type { ExpressionBuilder, Kysely, Selectable } from "kysely";
import type { Database } from "../postgres/database";
import type { Topic, TopicViewer, TopicWrite, TopicWriteOutcome } from "./core";
import type { TopicsRepository } from "./ports";

const toTopic = (row: Selectable<Database["topics"]>): Topic => ({
  id: TopicId.parse(row.id),
  author: MemberId.parse(row.author_member_id),
  text: row.text,
  private: row.private,
  position: row.position,
  addedAt: row.added_at,
});

const writtenColumns = ({ text, private: isPrivate }: TopicWrite) => ({
  ...(text === undefined ? {} : { text }),
  ...(isPrivate === undefined ? {} : { private: isPrivate }),
});

const outcomeOf = (rowsMatched: bigint): TopicWriteOutcome => (rowsMatched > 0n ? "matched" : "missed");

// Re-checked on write: the author may make the Topic private after the edit loaded it.
const visibleTo =
  ({ member, meetingStartedAt }: TopicViewer) =>
  (eb: ExpressionBuilder<Database, "topics">) =>
    eb.or([
      eb("private", "=", false),
      eb("author_member_id", "=", member),
      ...(meetingStartedAt === undefined ? [] : [eb("added_at", "<=", meetingStartedAt)]),
    ]);

export const makePostgresTopicsRepository = (db: Kysely<Database>): TopicsRepository => ({
  topicsOf: async (householdId) => {
    const rows = await db
      .selectFrom("topics")
      .selectAll()
      .where("household_id", "=", householdId)
      .execute();
    return rows.map(toTopic);
  },

  add: (householdId, { topic, inboxHoldsAtMost }) =>
    db.transaction().execute(async (trx) => {
      // NO KEY UPDATE serialises racing adds without blocking the FK checks' KEY SHARE locks.
      await trx
        .selectFrom("households")
        .select("id")
        .where("id", "=", householdId)
        .forNoKeyUpdate()
        .execute();
      const { count } = await trx
        .selectFrom("topics")
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .where("household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      if (Number(count) >= inboxHoldsAtMost) return err("topic-inbox-full");

      await trx
        .insertInto("topics")
        .values({
          id: topic.id,
          household_id: householdId,
          author_member_id: topic.author,
          text: topic.text,
          private: topic.private,
          position: topic.position,
          added_at: topic.addedAt,
        })
        .execute();
      return ok(undefined);
    }),

  update: async (householdId, viewer, write) => {
    const columns = writtenColumns(write);
    if (Object.keys(columns).length === 0) return "matched";
    const updated = await db
      .updateTable("topics")
      .set(columns)
      .where("id", "=", write.id)
      .where("household_id", "=", householdId)
      .where(visibleTo(viewer))
      .executeTakeFirst();
    return outcomeOf(updated.numUpdatedRows);
  },

  setPositions: async (householdId, positions) => {
    await db.transaction().execute(async (trx) => {
      for (const { id, position } of positions) {
        await trx
          .updateTable("topics")
          .set({ position })
          .where("id", "=", id)
          .where("household_id", "=", householdId)
          .execute();
      }
    });
  },

  remove: async (householdId, viewer, id) => {
    const deleted = await db
      .deleteFrom("topics")
      .where("id", "=", id)
      .where("household_id", "=", householdId)
      .where(visibleTo(viewer))
      .executeTakeFirst();
    return outcomeOf(deleted.numDeletedRows);
  },

  deleteHouseholdTopics: async (householdId) => {
    await db.deleteFrom("topics").where("household_id", "=", householdId).execute();
  },
});
