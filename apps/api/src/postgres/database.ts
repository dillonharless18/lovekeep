import { Kysely, PostgresDialect } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import pg from "pg";
import * as initialSchema from "./migrations/0001-couples";

export type Database = {
  couples: { id: string };
  members: { couple_id: string; position: number; name: string };
};

export const connectDatabase = (connectionString: string) =>
  new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString }),
    }),
  });

const migrations: Record<string, Migration> = {
  "0001-couples": initialSchema,
};

export const migrateToLatest = async (db: Kysely<Database>) => {
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  });
  const { error } = await migrator.migrateToLatest();
  if (error) throw error;
};
