import { setTimeout as wait } from "node:timers/promises";
import { sql } from "kysely";
import { connectDatabase } from "../postgres/database";

const LOSS_ARRIVES_WITHIN_MS = 500;

const [databaseUrl = "", lostWhen] = process.argv.slice(2);
if (lostWhen !== "between statements" && lostWhen !== "during a statement") {
  throw new Error(`Unknown moment to lose the connection: "${lostWhen}"`);
}
const db = connectDatabase({ kind: "url", url: databaseUrl });
const administrator = connectDatabase({ kind: "url", url: databaseUrl });

const transaction = await db
  .transaction()
  .execute(async (trx) => {
    if (lostWhen === "during a statement") {
      await sql`select pg_terminate_backend(pg_backend_pid())`.execute(trx);
      return;
    }
    const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(trx);
    await sql`select pg_terminate_backend(${rows[0]?.pid})`.execute(administrator);
    await wait(LOSS_ARRIVES_WITHIN_MS);
    await sql`select 1`.execute(trx);
  })
  .then(
    () => "committed",
    () => "failed",
  );
console.log(`Transaction ${transaction}`);

const { rows } = await sql<{ answer: number }>`select 1 as answer`.execute(db);
console.log(`Next statement answered ${rows[0]?.answer}`);

await Promise.all([db.destroy(), administrator.destroy()]);
