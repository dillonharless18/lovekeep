import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import { inject } from "vitest";
import { connectDatabase, migrateToLatest, type Database } from "../postgres/database";

export const makeFreshDatabases = () => {
  const serverUrl = inject("postgresServerUrl");
  const opened: Kysely<Database>[] = [];

  const create = async () => {
    const name = `fresh_${randomUUID()}`;
    const admin = connectDatabase({ kind: "url", url: serverUrl });
    await sql`create database ${sql.id(name)}`.execute(admin);
    await admin.destroy();

    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    const db = connectDatabase({ kind: "url", url: url.toString() });
    opened.push(db);
    return { db, url: url.toString() };
  };

  return {
    password: new URL(serverUrl).password,
    create,
    createMigrated: async () => {
      const database = await create();
      await migrateToLatest(database.db);
      return database;
    },
    closeAll: async () => {
      await Promise.all(opened.map((db) => db.destroy()));
    },
  };
};
