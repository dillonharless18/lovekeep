import { expoExportSharer } from "./expo-export-sharer";
import type * as InMemoryExpoModules from "./in-memory-expo-modules";

// Module mocks, justified: expo-file-system and expo-sharing are native and
// can't run under Jest. Both are replaced by in-memory stand-ins that keep
// state, and the tests assert on that state (what the cache holds, what was
// shared), not on calls. Jest hoists these above the imports.
jest.mock("expo-file-system", () => jest.requireActual("./in-memory-expo-modules").fileSystem);
jest.mock("expo-sharing", () => jest.requireActual("./in-memory-expo-modules").sharing);

const { standIn } = jest.requireActual<typeof InMemoryExpoModules>("./in-memory-expo-modules");

const file = { name: "kin-export-2026-11-01.json", contents: '{ "exportedAt": "…" }\n' };

beforeEach(() => {
  standIn.reset();
});

describe("expoExportSharer", () => {
  it("clears export copies an earlier share left in the cache, and nothing else", async () => {
    standIn.putInCache("kin-export-2026-10-30.json", "{}");
    standIn.putInCache("kin-export-2026-10-31.json", "{}");
    standIn.putInCache("avatar.png", "…");

    await expoExportSharer.clearLeftovers();

    expect(standIn.cacheFileNames()).toEqual(["avatar.png"]);
  });

  it("hands the file to the share sheet, then keeps no copy, old or new", async () => {
    standIn.putInCache("kin-export-2026-10-30.json", "{}");

    expect(await expoExportSharer.share(file)).toEqual({ ok: true, value: undefined });

    expect(standIn.shared()).toEqual([file]);
    expect(standIn.cacheFileNames()).toEqual([]);
  });

  it("keeps no copy when the share sheet fails", async () => {
    standIn.failShares(new Error("sheet failed"));

    expect(await expoExportSharer.share(file)).toEqual({ ok: false, error: "share-failed" });

    expect(standIn.cacheFileNames()).toEqual([]);
  });

  it("reports share-failed, writing nothing, on a phone that can't share", async () => {
    standIn.setSharingAvailable(false);

    expect(await expoExportSharer.share(file)).toEqual({ ok: false, error: "share-failed" });

    expect(standIn.cacheFileNames()).toEqual([]);
  });
});
