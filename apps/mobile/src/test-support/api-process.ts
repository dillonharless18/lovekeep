/// <reference types="node" />
import { spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";

const apiDirectory = resolve(__dirname, "../../../api");
const tsx = resolve(__dirname, "../../../../node_modules/.bin/tsx");

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer();
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

export const startApi = async () => {
  const port = await freePort();
  const api = spawn(tsx, ["src/main.ts"], {
    cwd: apiDirectory,
    env: { ...process.env, KIN_ADAPTERS: "fakes", PORT: String(port) },
  });
  await new Promise<void>((ready, failed) => {
    api.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) ready();
    });
    api.on("exit", (code) => failed(new Error(`API exited with ${code}`)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise<void>((stopped) => {
        api.once("exit", () => stopped());
        api.kill();
      }),
  };
};
