import { afterAll, describe, expect, it } from "vitest";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { runEntryPoint } from "../testing/run-entry-point";

const databases = makeFreshDatabases();

afterAll(databases.closeAll);

describe("a connection Postgres closes in the middle of a transaction", () => {
  it.each(["between statements", "during a statement"])(
    "fails that transaction, lost %s, and leaves the process running and the next statement answered",
    async (lostWhen) => {
      const { url } = await databases.create();
      const { exitCode, output } = await runEntryPoint(
        "src/testing/lose-connection-in-transaction.ts",
        [url, lostWhen],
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
    const { url } = await databases.create();
    const { exitCode, output } = await runEntryPoint(
      "src/testing/lose-connection-while-closing.ts",
      [url],
      {},
    );

    expect({ exitCode, lines: output.split("\n").filter(Boolean).toSorted() }).toEqual({
      exitCode: 0,
      lines: ["Database connection lost (error 57P01)", "Pool closed", "Postgres ended the connection: true"],
    });
  });
});
