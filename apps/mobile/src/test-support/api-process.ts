/// <reference types="node" />
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const STARTS_WITHIN_MS = 25_000;
const STOPS_WITHIN_MS = 10_000;
const LISTENING = /listening on \S+:(\d+)\n/;

type NodeProgram = {
  readonly nodeArguments: readonly string[];
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly node?: string;
  readonly startsWithinMs?: number;
  readonly stopsWithinMs?: number;
};

const after = <T>(ms: number, value: T) => {
  let timer: NodeJS.Timeout;
  const elapsed = new Promise<T>((resolveWith) => {
    timer = setTimeout(() => resolveWith(value), ms);
  });
  return { elapsed, cancel: () => clearTimeout(timer) };
};

export const startListening = async ({
  nodeArguments,
  cwd,
  env = {},
  node = process.execPath,
  startsWithinMs = STARTS_WITHIN_MS,
  stopsWithinMs = STOPS_WITHIN_MS,
}: NodeProgram) => {
  const child = spawn(node, nodeArguments, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const listening = new Promise<{ readonly port: number }>((resolveWith) => {
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
      const port = LISTENING.exec(stdout)?.[1];
      if (port) resolveWith({ port: Number(port) });
    });
  });
  const ended = new Promise<string>((resolveWith) => {
    child.once("error", (error) => resolveWith(`couldn't be spawned: ${error.message}`));
    child.once("close", (code, signal) => resolveWith(`exited with ${code ?? signal}`));
  });

  const deadline = after(startsWithinMs, `wasn't listening after ${startsWithinMs} ms`);
  const started = await Promise.race([listening, ended, deadline.elapsed]);
  deadline.cancel();
  if (typeof started === "string") {
    child.kill("SIGKILL");
    await ended;
    throw new Error(`The API ${started}\n${stderr}`);
  }

  return {
    port: started.port,
    stop: async () => {
      child.kill();
      const patience = after(stopsWithinMs, "still running");
      await Promise.race([ended, patience.elapsed]);
      patience.cancel();
      child.kill("SIGKILL");
      await ended;
    },
  };
};

export const startApi = async () => {
  const { port, stop } = await startListening({
    nodeArguments: ["--import", "tsx", "src/main.ts"],
    cwd: resolve(__dirname, "../../../api"),
    env: { LOVEKEEP_ADAPTERS: "fakes", PORT: "0" },
  });
  return { url: `http://127.0.0.1:${port}`, stop };
};
