import { describe, expect, it } from "vitest";
import { afterEarlyExit, MOST_API_STARTS } from "./lost-port";

const PORT = 64651;
const portTaken = (port: number) => ({
  exitCode: 1,
  output: `node:net:2390
    const ex = new UVExceptionWithHostPort(err, 'listen', address, port);
               ^

Error: listen EADDRINUSE: address already in use 0.0.0.0:${port}
    at Server.setupListenHandle [as _listen2] (node:net:2390:16) {
  code: 'EADDRINUSE',
  port: ${port}
}
`,
});

describe("what follows the API's exit before it listens", () => {
  it("is another start, said in a line, when another process took its port", () => {
    expect(afterEarlyExit(portTaken(PORT), { port: PORT, start: 1 })).toEqual({
      kind: "start-again",
      line: "The API lost port 64651 to another process. Making start 2 of 3 on a new port.",
    });
  });

  it("is a failure when the last start allowed lost its port too", () => {
    expect(afterEarlyExit(portTaken(PORT), { port: PORT, start: MOST_API_STARTS })).toEqual({ kind: "failed" });
  });

  it.each([
    ["another failure", { exitCode: 1, output: "The database is missing migrations this server needs" }],
    ["a port taken that isn't the API's own", portTaken(5432)],
    ["a port taken whose number only starts with the API's", portTaken(646510)],
    ["words about a port taken inside another error", { exitCode: 1, output: `Error: Gave up: listen EADDRINUSE: address already in use 0.0.0.0:${PORT}` }],
    ["a port taken as the cause of another error", { exitCode: 1, output: `Error: Gave up\n  [cause]: Error: listen EADDRINUSE: address already in use 0.0.0.0:${PORT}\n` }],
    ["a port taken with more said after it", { exitCode: 1, output: `Error: listen EADDRINUSE: address already in use 0.0.0.0:${PORT} by the audio store\n` }],
    ["another exit code", { ...portTaken(PORT), exitCode: 2 }],
    ["being killed at its time limit", { ...portTaken(PORT), exitCode: null }],
    ["ending without an error", { ...portTaken(PORT), exitCode: 0 }],
  ])("is a failure at once for %s", (_, exit) => {
    expect(afterEarlyExit(exit, { port: PORT, start: 1 })).toEqual({ kind: "failed" });
  });
});
