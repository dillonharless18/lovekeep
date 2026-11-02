// Runs in plain Node (see jest.integration.config.js), so it uses Node APIs.
/// <reference types="node" />
import { DEV_IDENTITY_TOKENS } from "@kin/shared";
import { spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { resolve } from "node:path";
import { makeHttpKinApi } from "./http-kin-api";
import { describeKinApi } from "./kin-api.shared-suite";

jest.setTimeout(30_000);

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

// A fresh API on fakes for each test, so no state carries between tests.
const startApi = async () => {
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

describeKinApi("HTTP adapter against the API on fakes", async () => {
  const { url, stop } = await startApi();
  return { api: makeHttpKinApi(url), identityToken: DEV_IDENTITY_TOKENS.apple, stop };
});
