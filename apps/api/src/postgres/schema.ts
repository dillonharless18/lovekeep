import { sql, type Kysely } from "kysely";
import { DEFAULT_MIGRATION_TABLE } from "kysely/migration";
import { migrations, type Database } from "./database";
import { describeWithoutMessage } from "./errors";
import { compareSchema, decideStart, type Schema } from "./schema-core";

const appliedMigrations = (db: Kysely<Database>) =>
  db
    .transaction()
    .setAccessMode("read only")
    .execute(async (trx) => {
      const table = await sql<{ found: string | null }>`select to_regclass(${DEFAULT_MIGRATION_TABLE}) as found`.execute(trx);
      if (!table.rows[0]?.found) return [];
      const { rows } = await sql<{ name: string }>`select name from ${sql.table(DEFAULT_MIGRATION_TABLE)} order by timestamp, name collate "C"`.execute(trx);
      return rows.map(({ name }) => name);
    });

export class SchemaUnreadable extends Error {
  // No cause: Node prints it whole when this ends the process, and a URL error holds the connection string.
  constructor(failure: unknown) {
    super(`Can't read which migrations the database holds (${describeWithoutMessage(failure)})`);
  }
}

export const readSchema = async (db: Kysely<Database>): Promise<Schema> => {
  const applied = await appliedMigrations(db).catch((error: unknown) => {
    throw new SchemaUnreadable(error);
  });
  return compareSchema(Object.keys(migrations).sort(), applied);
};

export const checkSchemaBeforeStarting = async (db: Kysely<Database>) => {
  const decision = decideStart(await readSchema(db));
  if (!decision.start) {
    throw new Error(
      `The database is missing migrations this server needs (${decision.missing.join(", ")}). Run "npm run migrate -w apps/api -- up", then start the server.`,
    );
  }
  if (decision.unknown.length > 0) {
    console.warn(`The database holds migrations this server doesn't know: ${decision.unknown.join(", ")}`);
  }
};
