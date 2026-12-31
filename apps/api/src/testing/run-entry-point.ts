import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ENTRY_POINT_LIMIT_MS } from "./time-limits";

const apiFolder = fileURLToPath(new URL("../..", import.meta.url));

export const startEntryPoint = (entryPoint: string, args: readonly string[], env: Readonly<Record<string, string>>) => {
  const child = spawn(process.execPath, ["--import", "tsx", entryPoint, ...args], {
    cwd: apiFolder,
    env: { PATH: process.env.PATH, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: ENTRY_POINT_LIMIT_MS,
    killSignal: "SIGKILL",
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<{ readonly exitCode: number | null; readonly output: string }>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (exitCode) => resolve({ exitCode, output }));
  });
  return { exited, output: () => output, askToStop: () => child.kill("SIGTERM"), stop: () => child.kill("SIGKILL") };
};

export const runEntryPoint = (...run: Parameters<typeof startEntryPoint>) => startEntryPoint(...run).exited;
