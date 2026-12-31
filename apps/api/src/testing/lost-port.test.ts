import { describe, expect, it } from "vitest";
import { afterStart, MOST_API_STARTS, type StartOutcome } from "./lost-port";

const PORT = 64651;
const portTaken = (port: number) => ({
  kind: "exited" as const,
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

const listeningOn = (host: string, { loopbackHeld }: { readonly loopbackHeld: boolean }) => ({
  kind: "listening" as const,
  host,
  loopbackHeld,
  output: `Lovekeep API (postgres) listening on ${host}:${PORT}\n`,
});

describe("what follows a start of the API", () => {
  it("is another start, said in a line, when it exited because another process held its port", () => {
    expect(afterStart(portTaken(PORT), { port: PORT, start: 1 })).toEqual({
      kind: "start-again",
      line: "The API lost port 64651 to another process. Making start 2 of 3 on a new port.",
    });
  });

  it("is another start, said in a line, when it listens on a port another process holds on loopback", () => {
    expect(afterStart(listeningOn("0.0.0.0", { loopbackHeld: true }), { port: PORT, start: 2 })).toEqual({
      kind: "start-again",
      line: "The API shares port 64651 with another process, which holds it on loopback. Making start 3 of 3 on a new port.",
    });
  });

  it("is the API's use when it listens on a port of its own, on the last start allowed too", () => {
    expect(afterStart(listeningOn("0.0.0.0", { loopbackHeld: false }), { port: PORT, start: MOST_API_STARTS })).toEqual({ kind: "ready" });
  });

  it("is the API's use when it listens on loopback only, so what holds the port there is the API", () => {
    expect(afterStart(listeningOn("127.0.0.1", { loopbackHeld: true }), { port: PORT, start: 1 })).toEqual({ kind: "ready" });
  });

  it("is a failure, saying why, when the last start allowed lost its port too", () => {
    expect(afterStart(portTaken(PORT), { port: PORT, start: MOST_API_STARTS })).toEqual({
      kind: "failed",
      reason: `The API exited with 1 before it listened\n${portTaken(PORT).output}`,
    });
    expect(afterStart(listeningOn("0.0.0.0", { loopbackHeld: true }), { port: PORT, start: MOST_API_STARTS })).toEqual({
      kind: "failed",
      reason: "The API listens on port 64651, but another listener holds it on loopback\nLovekeep API (postgres) listening on 0.0.0.0:64651\n",
    });
  });

  it.each([
    ["another failure", { kind: "exited", exitCode: 1, output: "The database is missing migrations this server needs" }],
    ["a port taken that isn't the API's own", portTaken(5432)],
    ["a port taken whose number only starts with the API's", portTaken(646510)],
    ["words about a port taken inside another error", { kind: "exited", exitCode: 1, output: `Error: Gave up: listen EADDRINUSE: address already in use 0.0.0.0:${PORT}` }],
    ["a port taken as the cause of another error", { kind: "exited", exitCode: 1, output: `Error: Gave up\n  [cause]: Error: listen EADDRINUSE: address already in use 0.0.0.0:${PORT}\n` }],
    ["a port taken with more said after it", { kind: "exited", exitCode: 1, output: `Error: listen EADDRINUSE: address already in use 0.0.0.0:${PORT} by the audio store\n` }],
    ["another exit code", { ...portTaken(PORT), exitCode: 2 }],
    ["being killed at its time limit", { ...portTaken(PORT), exitCode: null }],
    ["ending without an error", { ...portTaken(PORT), exitCode: 0 }],
  ] satisfies readonly [string, StartOutcome][])("is a failure at once for an exit after %s", (_, exit) => {
    expect(afterStart(exit, { port: PORT, start: 1 })).toEqual({
      kind: "failed",
      reason: `The API exited with ${exit.exitCode} before it listened\n${exit.output}`,
    });
  });
});
