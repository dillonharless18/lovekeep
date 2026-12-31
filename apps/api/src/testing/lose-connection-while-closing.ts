import { once } from "node:events";
import { connect, createServer, type AddressInfo } from "node:net";
import { sql } from "kysely";
import { connectDatabase } from "../postgres/database";

const [databaseUrl = ""] = process.argv.slice(2);
const postgres = new URL(databaseUrl);

let holdsBackGoodbyes = false;
const relay = createServer({ allowHalfOpen: true }, (fromPool) => {
  const toPostgres = connect(Number(postgres.port), postgres.hostname);
  fromPool.on("data", (chunk) => {
    if (!holdsBackGoodbyes) toPostgres.write(chunk);
  });
  toPostgres.pipe(fromPool);
});
relay.listen(0, "127.0.0.1");
await once(relay, "listening");

const relayed = new URL(databaseUrl);
relayed.host = `127.0.0.1:${(relay.address() as AddressInfo).port}`;
const db = connectDatabase({ kind: "url", url: relayed.toString() });
const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db);

holdsBackGoodbyes = true;
await db.destroy();
console.log("Pool closed");

const administrator = connectDatabase({ kind: "url", url: databaseUrl });
const ended = await sql<{ ended: boolean }>`select pg_terminate_backend(${rows[0]?.pid}) as ended`.execute(administrator);
console.log(`Postgres ended the connection: ${ended.rows[0]?.ended}`);
await administrator.destroy();
relay.close();
