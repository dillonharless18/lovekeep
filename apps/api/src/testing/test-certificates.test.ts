import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTestCertificates } from "./test-certificates";

let temporaryFiles: string;

beforeEach(() => {
  temporaryFiles = mkdtempSync(join(tmpdir(), "lovekeep-temporary-files-"));
  vi.stubEnv("TMPDIR", temporaryFiles);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(temporaryFiles, { recursive: true, force: true });
});

describe("makeTestCertificates", () => {
  it("leaves no key behind once removed", () => {
    const certificates = makeTestCertificates();
    expect(readdirSync(temporaryFiles)).toHaveLength(1);

    certificates.remove();
    expect(readdirSync(temporaryFiles)).toEqual([]);
  });

  it("leaves nothing behind when openssl can't make them", () => {
    vi.stubEnv("PATH", temporaryFiles);

    expect(() => makeTestCertificates()).toThrow("ENOENT");
    expect(readdirSync(temporaryFiles)).toEqual([]);
  });
});
