import { sql, type Kysely } from "kysely";
import { DEFAULT_MIGRATION_LOCK_TABLE, MIGRATION_LOCK_ID } from "kysely/migration";
import type { Database } from "./database";
import { SchemaUnreadable } from "./schema";

export const TABLE_WAIT_SECONDS = 2;

const LOCK = { lockTable: DEFAULT_MIGRATION_LOCK_TABLE, lockRowId: MIGRATION_LOCK_ID };

export const underMigrationLock = async <T>(db: Kysely<Database>, work: (connection: Kysely<Database>) => Promise<T>) =>
  db
    .connection()
    .execute(async (connection) => {
      const { adapter } = connection.getExecutor();
      await adapter.acquireMigrationLock(connection, LOCK);
      try {
        await sql`set lock_timeout = ${sql.lit(`${TABLE_WAIT_SECONDS}s`)}`.execute(connection);
        return await work(connection);
      } finally {
        await adapter.releaseMigrationLock(connection, LOCK).catch(() => {});
      }
    })
    .catch((error: unknown) => {
      throw error instanceof SchemaUnreadable ? error : new SchemaUnreadable(error);
    });
