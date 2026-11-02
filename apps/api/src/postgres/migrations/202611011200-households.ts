import { sql, type Kysely } from "kysely";

// Couple is renamed Household (ticket 26), which holds two or more Members.
// Renames only, so every row stays as it was. Members already have a position,
// which keeps a Household's Member order for any number of Members.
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
