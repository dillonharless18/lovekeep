import { err, MemberId, ok, TopicId } from "@lovekeep/shared";
import { sql, type ExpressionBuilder, type Kysely, type Selectable } from "kysely";
import { hasSameLink } from "../households/core";
import { hasSameLinkInSql, storedMember } from "../households/postgres-households-repository";
import type { Reveal } from "../meetings/core";
import type { Database } from "../postgres/database";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import { seesEach, type Topic, type TopicViewer, type TopicWrite, type TopicWriteOutcome } from "./core";
import type { TopicsRepository } from "./ports";

// An API from before private_since, still running during a deploy, makes a Topic private without writing it: none is stored, or an earlier time stays.
const toTopic = (row: Selectable<Database["topics"]>): Topic => ({
  id: TopicId.parse(row.id),
  author: MemberId.parse(row.author_member_id),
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

const revealedBy = (reveals: readonly Reveal[]) => (eb: ExpressionBuilder<Database, "topics">) =>
  eb.or([
    eb("private", "=", false),
    ...reveals.map(({ memberId, givenAt }) => eb.and([eb("author_member_id", "=", memberId), eb(storedPrivateSince, "<=", givenAt)])),
  ]);

// Re-checked on write: the author may make the Topic private after the edit loaded it.
const visibleTo =
  ({ member, reveals }: TopicViewer) =>
  (eb: ExpressionBuilder<Database, "topics">) =>
    eb.or([eb("author_member_id", "=", member), revealedBy(reveals)(eb)]);

// Waits for a leave that is under way, which holds the Member's lock: a Topic made private after
// the leave deleted the leaver's Private Topics would be shown to whoever is linked to the Member next.
const isStillLinked = ({ member, identity }: TopicViewer) => (eb: ExpressionBuilder<Database, "topics">) =>
  eb.exists(
    eb.selectFrom("members").select("members.id").where("members.id", "=", member).where(hasSameLinkInSql(identity)).forShare(),
  );

export const makePostgresTopicsRepository = (db: Kysely<Database>): TopicsRepository => ({
  topicsOf: async (householdId) => {
    const rows = await db
      .selectFrom("topics")
      .selectAll()
      .where("household_id", "=", householdId)
      .execute();
    return rows.map(toTopic);
  },

  add: (householdId, { topic, addedBy, inboxHoldsAtMost }) =>
    db.transaction().execute(async (trx) => {
      await lockHouseholdWithoutBlockingForeignKeyChecks(trx, householdId);
      const { count } = await trx
        .selectFrom("topics")
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .where("household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      if (Number(count) >= inboxHoldsAtMost) return err("topic-inbox-full");
      if (topic.privateSince && !hasSameLink(await storedMember(trx, topic.author), addedBy)) return err("member-link-changed");

      await trx
        .insertInto("topics")
        .values({
          id: topic.id,
          household_id: householdId,
          author_member_id: topic.author,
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
      .$if(write.privateSince instanceof Date, (update) => update.where(isStillLinked(viewer)))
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

  removeUnrevealedOf: async (householdId, { member, reveals }) => {
    await db
      .with("unrevealed", (cte) =>
        cte
          .selectFrom("topics")
          .select("id")
          .where("household_id", "=", householdId)
          .where("author_member_id", "=", member)
          .where((eb) => eb.not(revealedBy(reveals)(eb)))
          .orderBy("id")
          .forUpdate(),
      )
      .deleteFrom("topics")
      .where("id", "in", (eb) => eb.selectFrom("unrevealed").select("unrevealed.id"))
      .execute();
  },

  deleteHouseholdTopics: async (householdId) => {
    await db.deleteFrom("topics").where("household_id", "=", householdId).execute();
  },
});
