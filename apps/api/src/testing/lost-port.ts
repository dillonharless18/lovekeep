export const MOST_API_STARTS = 3;

export type Exit = { readonly exitCode: number | null; readonly output: string };
type Start = { readonly port: number; readonly start: number };
type AfterEarlyExit = { readonly kind: "start-again"; readonly line: string } | { readonly kind: "failed" };

const PORT_TAKEN = /^Error: listen EADDRINUSE: address already in use \S+:(\d+)$/m;

const lostItsPort = ({ exitCode, output }: Exit, port: number) =>
  exitCode === 1 && PORT_TAKEN.exec(output)?.[1] === String(port);

export const afterEarlyExit = (exit: Exit, { port, start }: Start): AfterEarlyExit =>
  start < MOST_API_STARTS && lostItsPort(exit, port)
    ? {
        kind: "start-again",
        line: `The API lost port ${port} to another process. Making start ${start + 1} of ${MOST_API_STARTS} on a new port.`,
      }
    : { kind: "failed" };
