import { HouseholdExport, HouseholdId, MemberId } from "@kin/shared";
import { exportFileFor, failureOffer, isExportFileName } from "./core";

const exported: HouseholdExport = {
  exportedAt: "2026-11-01T09:30:00.000Z",
  household: {
    id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    language: "en",
    timeZone: "America/New_York",
    members: [
      { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true },
      { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: false },
    ],
  },
  sections: { topics: [{ title: "Weekend away" }] },
};

describe("exportFileFor", () => {
  it("names the file after the day it was exported", () => {
    expect(exportFileFor(exported).name).toBe("kin-export-2026-11-01.json");
  });

  it("holds the whole export, readable as the same document", () => {
    expect(HouseholdExport.parse(JSON.parse(exportFileFor(exported).contents))).toEqual(exported);
  });

  it("is laid out for a person to read, one value per line", () => {
    expect(exportFileFor(exported).contents).toContain('\n  "exportedAt": "2026-11-01T09:30:00.000Z",\n');
  });
});

describe("isExportFileName", () => {
  it("recognises the files exportFileFor names", () => {
    expect(isExportFileName(exportFileFor(exported).name)).toBe(true);
  });

  it.each(["kin-export-2026-11-01.json.tmp", "notes.json", "kin-export-latest.json", "x-kin-export-2026-11-01.json"])(
    "leaves other files alone: %s",
    (name) => {
      expect(isExportFileName(name)).toBe(false);
    },
  );
});

describe("failureOffer", () => {
  it("offers another try when Kin can't be reached", () => {
    expect(failureOffer("export", "unreachable")).toEqual({ message: "common.unreachable", next: "retry" });
    expect(failureOffer("delete", "unreachable")).toEqual({ message: "common.unreachable", next: "retry" });
    expect(failureOffer("sign-out", "unreachable")).toEqual({ message: "common.unreachable", next: "retry" });
  });

  it("offers another try, after a wait, when the export was rate limited", () => {
    expect(failureOffer("export", "rate-limited")).toEqual({ message: "yourData.exportRateLimited", next: "retry" });
  });

  it("words a rate-limited sign-out for the phone, not the export", () => {
    expect(failureOffer("sign-out", "rate-limited")).toEqual({ message: "yourData.signOutRateLimited", next: "retry" });
  });

  it("offers another try when the phone couldn't share the export", () => {
    expect(failureOffer("export", "share-failed")).toEqual({ message: "yourData.shareFailed", next: "retry" });
  });

  it("offers signing in again when Kin has ended the session", () => {
    expect(failureOffer("delete", "signed-out")).toEqual({
      message: "yourData.signInAgainToDelete",
      next: "sign-in-again",
    });
  });
});
