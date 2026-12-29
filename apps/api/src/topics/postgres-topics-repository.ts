import { err, MemberId, ok, TopicId } from "@lovekeep/shared";
import { sql, type ExpressionBuilder, type Kysely, type Selectable } from "kysely";
import type { Database } from "../postgres/database";
import { serialiseAddsWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import { seesEach, type Topic, type TopicViewer, type TopicWrite, type TopicWriteOutcome } from "./core";
import type { TopicsRepository } from "./ports";

// An API from before private_since, still running during a deploy, makes a Topic private without writing it: none is stored, or an earlier time stays.
const toTopic = (row: Selectable<Database["topics"]>): Topic => ({
  id: TopicId.parse(row.id),
  author: MemberId.parse(row.author_member_id),
  typist: row.typist_member_id === null ? null : MemberId.parse(row.typist_member_id),
  text: row.text,
  privateSince: row.private ? (row.private_since ?? row.added_at) : null,
  position: row.position,
  addedAt: row.added_at,
});

const storedPrivateSince = sql<Date>`coalesce(private_since, added_at)`;

const writtenColumns = ({ text, privateSince }: TopicWrite) => ({
  ...(text === undefined ? {} : { text }),
  ...(privateSince === undefined
    ? {}
    : {
        private: privateSince !== null,
        private_since: privateSince && sql<Date>`case when private then ${storedPrivateSince} else ${privateSince} end`,
      }),
});

const outcomeOf = (rowsMatched: bigint): TopicWriteOutcome => (rowsMatched > 0n ? "matched" : "missed");

// Re-checked on write: the author may make the Topic private after the edit loaded it.
const visibleTo =
  ({ member, revealedUpTo }: TopicViewer) =>
  (eb: ExpressionBuilder<Database, "topics">) =>
    eb.or([
      eb("private", "=", false),
      eb("author_member_id", "=", member),
      ...(revealedUpTo === undefined ? [] : [eb(storedPrivateSince, "<=", revealedUpTo)]),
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

  add: (householdId, viewer, { topic, limits }) =>
    db.transaction().execute(async (trx) => {
      await serialiseAddsWithoutBlockingForeignKeyChecks(trx, householdId);
      const { held, seen } = await trx
        .selectFrom("topics")
        .select((eb) => [
          eb.fn.countAll<string>().as("held"),
          eb.fn.countAll<string>().filterWhere(visibleTo(viewer)).as("seen"),
        ])
        .where("household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      if (Number(held) >= limits.householdHoldsAtMost || Number(seen) >= limits.inboxHoldsAtMost) {
        return err("topic-inbox-full");
      }

      await trx
        .insertInto("topics")
        .values({
          id: topic.id,
          household_id: householdId,
          author_member_id: topic.author,
          typist_member_id: topic.typist,
          text: topic.text,
          private: topic.privateSince !== null,
          private_since: topic.privateSince,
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

  setPositions: (householdId, viewer, { order, positions }) =>
    db.transaction().execute(async (trx) => {
      const held = await trx
        .selectFrom("topics")
        .selectAll()
        .where("household_id", "=", householdId)
        .orderBy("id")
        .forUpdate()
        .execute();
      if (!seesEach(held.map(toTopic), viewer, order)) return "missed";
      for (const { id, position } of positions) {
        await trx
          .updateTable("topics")
          .set({ position })
          .where("id", "=", id)
          .where("household_id", "=", householdId)
          .execute();
      }
      return "matched";
    }),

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
