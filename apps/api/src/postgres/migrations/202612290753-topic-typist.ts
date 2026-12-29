import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("topics").addColumn("typist_member_id", "uuid").execute();
  await sql`
    alter table topics add constraint topics_typist_fkey
      foreign key (household_id, typist_member_id) references members (household_id, id)
      on delete set null (typist_member_id)
  `.execute(db);
  await db.schema.createIndex("topics_typist_member_id").on("topics").column("typist_member_id").execute();
  // Only a linked Member can have typed a Topic. Where two are linked, the rows don't say which one did.
  await sql`
    update topics set typist_member_id = linked.id
    from members linked
    where linked.household_id = topics.household_id
      and linked.identity_subject is not null
      and not exists (
        select from members other
        where other.household_id = linked.household_id
          and other.id <> linked.id
          and other.identity_subject is not null
      )
  `.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("topics").dropColumn("typist_member_id").execute();
};
