import { Kysely, PostgresDialect, type Generated } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import pg from "pg";
import * as initialSchema from "./migrations/0001-couples";
import * as signIn from "./migrations/0002-sign-in";

export type Database = {
  couples: { id: string; language: string };
  members: {
    id: string;
    couple_id: string;
    position: number;
    name: string;
    email: string | null;
    identity_provider: string | null;
    identity_subject: string | null;
  };
  sessions: {
    token_hash: string;
    identity_provider: string;
    identity_subject: string;
    created_at: Generated<Date>;
  };
};

export const connectDatabase = (connectionString: string) =>
  new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString }),
    }),
  });

export const migrations: Record<string, Migration> = {
  "0001-couples": initialSchema,
  "0002-sign-in": signIn,
};

export const makeMigrator = (db: Kysely<Database>) =>
  new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  });

export const migrateToLatest = async (db: Kysely<Database>) => {
  const { error } = await makeMigrator(db).migrateToLatest();
  if (error) throw error;
};
