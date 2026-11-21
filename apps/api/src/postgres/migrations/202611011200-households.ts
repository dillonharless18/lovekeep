import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("couples").renameTo("households").execute();
  await sql`alter table households rename constraint couples_pkey to households_pkey`.execute(db);
  await db.schema.alterTable("members").renameColumn("couple_id", "household_id").execute();
  await sql`alter table members rename constraint members_couple_id_fkey to members_household_id_fkey`.execute(db);
  await sql`alter table members rename constraint members_couple_position_key to members_household_position_key`.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await sql`alter table members rename constraint members_household_position_key to members_couple_position_key`.execute(db);
  await sql`alter table members rename constraint members_household_id_fkey to members_couple_id_fkey`.execute(db);
  await db.schema.alterTable("members").renameColumn("household_id", "couple_id").execute();
  await sql`alter table households rename constraint households_pkey to couples_pkey`.execute(db);
  await db.schema.alterTable("households").renameTo("couples").execute();
};
