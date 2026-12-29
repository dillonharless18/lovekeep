import { sql, type Kysely } from "kysely";
import { DEFAULT_MIGRATION_LOCK_TABLE, MIGRATION_LOCK_ID } from "kysely/migration";
import type { Database } from "./database";
import { isStatementTimeout } from "./errors";
import { SchemaUnreadable } from "./schema";

export const TABLE_WAIT_SECONDS = 2;

const LOCK = { lockTable: DEFAULT_MIGRATION_LOCK_TABLE, lockRowId: MIGRATION_LOCK_ID };

export class AnotherMigrateRunning extends Error {
  constructor() {
    super("Nothing was changed: another migrate is still running. Run it again when that one has ended.");
  }
}

const limitWaits = (connection: Kysely<Database>) =>
  sql`select set_config('lock_timeout', ${`${TABLE_WAIT_SECONDS}s`}, false),
    set_config('idle_in_transaction_session_timeout', '30s', false),
    set_config('idle_session_timeout', '30s', false)`.execute(connection);

export const underMigrationLock = async <T>(db: Kysely<Database>, work: (connection: Kysely<Database>) => Promise<T>) => {
  let locked = false;
  return db
    .connection()
    .execute(async (connection) => {
      const { adapter } = connection.getExecutor();
      await limitWaits(connection);
      await adapter.acquireMigrationLock(connection, LOCK);
      locked = true;
      try {
        return await work(connection);
      } finally {
        await adapter.releaseMigrationLock(connection, LOCK).catch(() => {});
        await sql`reset all`.execute(connection).catch(() => {});
      }
    })
    .catch((error: unknown) => {
      if (locked) throw error;
      throw isStatementTimeout(error) ? new AnotherMigrateRunning() : new SchemaUnreadable(error);
    });
};
