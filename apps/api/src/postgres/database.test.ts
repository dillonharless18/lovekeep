import { createServer, type Server, type Socket } from "node:net";
import { sql } from "kysely";
import { afterEach, describe, expect, it } from "vitest";
import { connectDatabase } from "./database";

let silentDatabase: Server | undefined;
const heldOpen: Socket[] = [];

const startSilentDatabase = async () => {
  silentDatabase = createServer((socket) => {
    heldOpen.push(socket);
  });
  await new Promise<void>((resolve) => silentDatabase?.listen(0, "127.0.0.1", resolve));
  const address = silentDatabase.address();
  if (address === null || typeof address === "string") throw new Error("The silent database has no port");
  return `postgres://lovekeep:lovekeep@127.0.0.1:${address.port}/lovekeep`;
};

afterEach(async () => {
  for (const socket of heldOpen.splice(0)) socket.destroy();
  await new Promise((resolve) => silentDatabase?.close(resolve) ?? resolve(undefined));
});

describe("connectDatabase", () => {
  it("gives up on a database that takes the connection but never answers", async () => {
    const db = connectDatabase({ kind: "url", url: await startSilentDatabase() }, { limits: { connectMs: 100, statementMs: 1_000, answerMs: 1_000 } });
    const startedAt = Date.now();

    await expect(sql`select 1`.execute(db)).rejects.toThrow(/timeout/i);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    await db.destroy();
  });
});
