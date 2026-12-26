/// <reference types="node" />
import { connect } from "node:net";
import { startListening } from "./api-process";

const running = (script: string) => ({ nodeArguments: ["-e", script], cwd: __dirname });

const failureOf = async (starting: Promise<unknown>) => {
  const error: unknown = await starting.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof Error)) throw new Error("the start didn't fail");
  return error.message;
};

jest.setTimeout(30_000);

const pidIn = (text: string) => Number(/pid (\d+)/.exec(text)?.[1]);
const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const isListeningOn = (port: number) =>
  new Promise<boolean>((resolveWith) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolveWith(true);
    });
    socket.once("error", () => resolveWith(false));
  });

const ANNOUNCE_THEN_STAY = `
  const server = require("node:net").createServer().listen(0, "127.0.0.1", () =>
    console.log("listening on 127.0.0.1:" + server.address().port));
`;

describe("starting the API's process", () => {
  it("fails with what the process wrote to stderr when it exits before listening", async () => {
    const failure = await failureOf(startListening(running(`console.error("EADDRINUSE: port taken"); process.exit(1)`)));

    expect(failure).toContain("exited with 1");
    expect(failure).toContain("EADDRINUSE: port taken");
  });

  it("fails when the program can't be spawned", async () => {
    const failure = await failureOf(startListening({ ...running(""), node: "/nowhere/node" }));

    expect(failure).toContain("/nowhere/node ENOENT");
  });

  it("fails at its deadline, leaving no process behind, when the process never listens", async () => {
    const stuck = `console.error("pid " + process.pid); setInterval(() => {}, 1000)`;

    const failure = await failureOf(startListening({ ...running(stuck), startsWithinMs: 5_000 }));

    expect(failure).toContain("wasn't listening after 5000 ms");
    expect(pidIn(failure)).toBeGreaterThan(0);
    expect(isRunning(pidIn(failure))).toBe(false);
  });

  it("reads the port from the start line, and stops more than once without waiting", async () => {
    const { port, stop } = await startListening(running(ANNOUNCE_THEN_STAY));

    expect(await isListeningOn(port)).toBe(true);
    await stop();
    await stop();
    expect(await isListeningOn(port)).toBe(false);
  });

  it("stops a process that ignores the request to", async () => {
    const { port, stop } = await startListening({
      ...running(`process.on("SIGTERM", () => {}); ${ANNOUNCE_THEN_STAY}`),
      stopsWithinMs: 200,
    });

    await stop();

    expect(await isListeningOn(port)).toBe(false);
  });
});
