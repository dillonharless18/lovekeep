import { createHmac } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { Database } from "../postgres/database";
import { windowOpenedBy } from "./core";
import type { RequestCounter } from "./ports";

// A key names an Identity or an address, and a bare hash of an address can be reversed by trying them all.
const hashOf = (key: string, secret: string) =>
  createHmac("sha256", secret).update(`request-window\n${key}`).digest("base64url");

export const makePostgresRequestCounter = (db: Kysely<Database>, secret: string): RequestCounter => ({
  count: async (request) => {
    const opened = windowOpenedBy(request);
    const { requests, resets_at } = await db
      .insertInto("request_windows")
      .values({ key_hash: hashOf(request.key, secret), requests: opened.requests, resets_at: opened.resetsAt })
      .onConflict((conflict) =>
        conflict.column("key_hash").doUpdateSet({
          requests: sql`case when request_windows.resets_at <= ${request.now} then excluded.requests else request_windows.requests + 1 end`,
          resets_at: sql`case when request_windows.resets_at <= ${request.now} then excluded.resets_at else request_windows.resets_at end`,
        }),
      )
      .returning(["requests", "resets_at"])
      .executeTakeFirstOrThrow();
    return { requests, resetsAt: resets_at };
  },

  removeExpired: async ({ now, atMost }) => {
    const removed = await db
      // Materialized, because Postgres may otherwise run the limited select again for each row and remove more than asked.
      .with(
        (cte) => cte("expired").materialized(),
        (from) =>
          from
            .selectFrom("request_windows")
            .select("key_hash")
            .where("resets_at", "<=", now)
            .orderBy("resets_at")
            .limit(atMost)
            .forUpdate()
            .skipLocked(),
      )
      .deleteFrom("request_windows")
      .using("expired")
      .whereRef("request_windows.key_hash", "=", "expired.key_hash")
      .executeTakeFirst();
    return Number(removed.numDeletedRows);
  },
});
