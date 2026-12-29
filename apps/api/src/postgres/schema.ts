import { sql, type Kysely } from "kysely";
import { DEFAULT_MIGRATION_TABLE } from "kysely/migration";
import { migrations, type Database } from "./database";
import { describeWithoutMessage } from "./errors";
import { compareSchema, type Schema } from "./schema-core";

const appliedMigrations = (db: Kysely<Database>) =>
  db
    .transaction()
    .setAccessMode("read only")
    .execute(async (trx) => {
      const table = await sql<{ found: string | null }>`select to_regclass(${DEFAULT_MIGRATION_TABLE}) as found`.execute(trx);
      if (!table.rows[0]?.found) return [];
      const { rows } = await sql<{ name: string }>`select name from ${sql.table(DEFAULT_MIGRATION_TABLE)} order by name`.execute(trx);
      return rows.map(({ name }) => name);
    });

export const readSchema = async (db: Kysely<Database>): Promise<Schema> => {
  const applied = await appliedMigrations(db).catch((error: unknown) => {
    // No cause: Node prints it whole when this ends the process, and a URL error holds the connection string.
    throw new Error(`Can't read which migrations the database holds (${describeWithoutMessage(error)})`);
  });
  return compareSchema(Object.keys(migrations).sort(), applied);
};
