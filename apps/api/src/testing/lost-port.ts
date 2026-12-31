export const MOST_API_STARTS = 3;

export type Exited = { readonly kind: "exited"; readonly exitCode: number | null; readonly output: string };
type Listening = { readonly kind: "listening"; readonly host: string; readonly loopbackHeld: boolean; readonly output: string };
export type StartOutcome = Exited | Listening;
type Start = { readonly port: number; readonly start: number };
type AfterStart =
  | { readonly kind: "ready" }
  | { readonly kind: "start-again"; readonly line: string }
  | { readonly kind: "failed"; readonly reason: string };

export const EVERY_INTERFACE = "0.0.0.0";
const PORT_TAKEN = /^Error: listen EADDRINUSE: address already in use \S+:(\d+)$/m;

const lostItsPort = ({ exitCode, output }: Exited, port: number) =>
  exitCode === 1 && PORT_TAKEN.exec(output)?.[1] === String(port);

const unlessLast = (start: number, lost: string, reason: string): AfterStart =>
  start < MOST_API_STARTS
    ? { kind: "start-again", line: `${lost}. Making start ${start + 1} of ${MOST_API_STARTS} on a new port.` }
    : { kind: "failed", reason };

export const afterStart = (outcome: StartOutcome, { port, start }: Start): AfterStart => {
  if (outcome.kind === "listening") {
    const heldByAnother = outcome.host === EVERY_INTERFACE && outcome.loopbackHeld;
    return heldByAnother
      ? unlessLast(
          start,
          `The API shares port ${port} with another process, which holds it on loopback`,
          `The API listens on port ${port}, but another listener holds it on loopback\n${outcome.output}`,
        )
      : { kind: "ready" };
  }
  const reason = `The API exited with ${outcome.exitCode} before it listened\n${outcome.output}`;
  return lostItsPort(outcome, port)
    ? unlessLast(start, `The API lost port ${port} to another process`, reason)
    : { kind: "failed", reason };
};
