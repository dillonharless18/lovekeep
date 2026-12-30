import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runEntryPoint } from "../testing/run-entry-point";

let container: StartedPostgreSqlContainer;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17-alpine").start();
});

afterAll(async () => {
  await container?.stop();
});

describe("a connection Postgres closes in the middle of a transaction", () => {
  it.each(["between statements", "during a statement"])(
    "fails that transaction, lost %s, and leaves the process running and the next statement answered",
    async (lostWhen) => {
      const { exitCode, output } = await runEntryPoint(
        "src/testing/lose-connection-in-transaction.ts",
        [container.getConnectionUri(), lostWhen],
        {},
      );

      expect({ exitCode, lines: output.split("\n").filter(Boolean).toSorted() }).toEqual({
        exitCode: 0,
        lines: [
          expect.stringMatching(/^Database connection lost \([^)]+\)$/),
          "Next statement answered 1",
          "Transaction failed",
        ],
      });
    },
  );
});

describe("a connection Postgres closes after its pool has closed", () => {
  it("logs the loss and lets the process end normally", async () => {
    const { exitCode, output } = await runEntryPoint(
      "src/testing/lose-connection-while-closing.ts",
      [container.getConnectionUri()],
      {},
    );

    expect({ exitCode, lines: output.split("\n").filter(Boolean).toSorted() }).toEqual({
      exitCode: 0,
      lines: ["Database connection lost (error 57P01)", "Pool closed", "Postgres ended the connection: true"],
    });
  });
});
