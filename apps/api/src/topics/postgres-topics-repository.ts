import { MemberId, TopicId } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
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

  add: async (householdId, topic) => {
    await db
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
  },

  update: async (householdId, write) => {
    const columns = writtenColumns(write);
    if (Object.keys(columns).length === 0) return;
    await db
      .updateTable("topics")
      .set(columns)
      .where("id", "=", write.id)
      .where("household_id", "=", householdId)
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

  remove: async (householdId, id) => {
    await db
      .deleteFrom("topics")
      .where("id", "=", id)
      .where("household_id", "=", householdId)
      .execute();
  },

  deleteHouseholdTopics: async (householdId) => {
    await db.deleteFrom("topics").where("household_id", "=", householdId).execute();
  },
});
