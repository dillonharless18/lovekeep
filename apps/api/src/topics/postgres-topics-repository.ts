import { err, MemberId, ok, TopicId } from "@kin/shared";
import type { ExpressionBuilder, Kysely, Selectable } from "kysely";
import type { Database } from "../postgres/database";
import type { Topic, TopicWrite } from "./core";
import type { TopicsRepository } from "./ports";

const toTopic = (row: Selectable<Database["topics"]>): Topic => ({
  id: TopicId.parse(row.id),
  author: MemberId.parse(row.author_member_id),
  text: row.text,
  private: row.private,
  position: row.position,
  addedAt: row.added_at,
});

// The columns a write names, and no others.
const writtenColumns = ({ text, private: isPrivate }: TopicWrite) => ({
  ...(text === undefined ? {} : { text }),
  ...(isPrivate === undefined ? {} : { private: isPrivate }),
});

// A Topic the viewer can see, as the core decides it: not another Member's
// Private Topic. Checked again as the row is written, since its author may
// make it private after an edit loaded it.
const visibleTo =
  (viewer: MemberId) =>
  (eb: ExpressionBuilder<Database, "topics">) =>
    eb.or([eb("private", "=", false), eb("author_member_id", "=", viewer)]);

// Every statement is limited to the Household it's given, so an id from
// another Household reaches nothing.
export const makePostgresTopicsRepository = (db: Kysely<Database>): TopicsRepository => ({
  topicsOf: async (householdId) => {
    const rows = await db
      .selectFrom("topics")
      .selectAll()
      .where("household_id", "=", householdId)
      .execute();
    return rows.map(toTopic);
  },

  // Locks the Household's row, so adds to one inbox take turns between the
  // count and the insert, and racing adds can't pass the limit together.
  add: (householdId, { topic, inboxHoldsAtMost }) =>
    db.transaction().execute(async (trx) => {
      await trx
        .selectFrom("households")
        .select("id")
        .where("id", "=", householdId)
        .forUpdate()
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
    if (Object.keys(columns).length === 0) return;
    await db
      .updateTable("topics")
      .set(columns)
      .where("id", "=", write.id)
      .where("household_id", "=", householdId)
      .where(visibleTo(viewer))
      .execute();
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
    await db
      .deleteFrom("topics")
      .where("id", "=", id)
      .where("household_id", "=", householdId)
      .where(visibleTo(viewer))
      .execute();
  },

  deleteHouseholdTopics: async (householdId) => {
    await db.deleteFrom("topics").where("household_id", "=", householdId).execute();
  },
});
