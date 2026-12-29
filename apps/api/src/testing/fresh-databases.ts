import { sql, type Kysely } from "kysely";
import { connectDatabase, type Database } from "../postgres/database";

export const makeFreshDatabases = (serverUrl: () => string) => {
  const opened: Kysely<Database>[] = [];
  let created = 0;

  return {
    create: async () => {
      const name = `fresh_${++created}`;
      const admin = connectDatabase(serverUrl());
      await sql`create database ${sql.id(name)}`.execute(admin);
      await admin.destroy();

      const url = new URL(serverUrl());
      url.pathname = `/${name}`;
      const db = connectDatabase(url.toString());
      opened.push(db);
      return { db, url: url.toString() };
    },
    closeAll: () => Promise.all(opened.map((db) => db.destroy())),
  };
};
