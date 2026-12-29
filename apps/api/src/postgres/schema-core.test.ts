import { describe, expect, it } from "vitest";
import { compareSchema, decideMigration, decideStart, migrateCommandFrom, unknownMigrationsLine } from "./schema-core";

describe("compareSchema", () => {
  it("tells applied, pending and unknown migrations apart, wherever a pending one falls", () => {
    expect(compareSchema(["1-a", "2-b", "3-c"], ["1-a", "3-c", "4-newer"])).toEqual({
      applied: ["1-a", "3-c"],
      pending: ["2-b"],
      unknown: ["4-newer"],
    });
  });
});

describe("compareSchema's applied migrations", () => {
  it("stay in the order they were applied, not by name", () => {
    expect(compareSchema(["1-a", "2-b", "3-c"], ["1-a", "3-c", "2-b"]).applied).toEqual(["1-a", "3-c", "2-b"]);
  });
});

describe("migrateCommandFrom", () => {
  it.each([
    [["up"], { kind: "up" }],
    [["status"], { kind: "status" }],
    [["down"], { kind: "down", confirmed: false }],
    [["down", "--yes"], { kind: "down", confirmed: true }],
    [["down", "1-a"], { kind: "down", keep: "1-a", confirmed: false }],
    [["down", "1-a", "--yes"], { kind: "down", keep: "1-a", confirmed: true }],
    [["down", "--yes", "1-a"], { kind: "down", keep: "1-a", confirmed: true }],
  ])("reads %j", (args, command) => {
    expect(migrateCommandFrom(args)).toEqual(command);
  });

  it.each([[[]], [["sideways"]], [["up", "1-a"]], [["status", "1-a"]], [["down", "1-a", "2-b"]], [["up", "--yes"]], [["status", "--yes"]], [["down", "1-a", "--force"]]])("refuses %j", (args) => {
    expect(migrateCommandFrom(args)).toBeUndefined();
  });
});

describe("decideMigration", () => {
  const known = ["1-a", "2-b", "3-c", "4-d"];
  const appliedOutOfNameOrder = compareSchema(known, ["1-a", "3-c", "2-b"]);
  const down = (keep: string, confirmed: boolean) => ({ kind: "down", keep, confirmed }) as const;
  const downByOne = { kind: "down", confirmed: false } as const;

  it("shows what a named down would take, last applied first, until it is confirmed", () => {
    expect(decideMigration(down("1-a", false), appliedOutOfNameOrder)).toEqual({
      kind: "preview-down",
      keep: "1-a",
      takesDown: ["2-b", "3-c"],
    });
    expect(decideMigration(down("1-a", true), appliedOutOfNameOrder)).toEqual({ kind: "take-down", keep: "1-a" });
  });

  it.each([false, true])("only shows what a down without a name would take (--yes: %s)", (confirmed) => {
    expect(decideMigration({ kind: "down", confirmed }, appliedOutOfNameOrder)).toEqual({
      kind: "preview-down",
      keep: "3-c",
      takesDown: ["2-b"],
    });
  });

  it.each([false, true])("has nothing to take down after the last applied migration (--yes: %s)", (confirmed) => {
    expect(decideMigration(down("2-b", confirmed), appliedOutOfNameOrder)).toEqual({ kind: "nothing-to-take-down" });
  });

  it("always keeps the first migration", () => {
    expect(decideMigration(downByOne, compareSchema(known, ["1-a"]))).toEqual({ kind: "refuse-only-applied", only: "1-a" });
    expect(decideMigration(downByOne, compareSchema(known, []))).toEqual({ kind: "nothing-to-take-down" });
  });

  it("refuses to go down to a migration that isn't applied, which would go up instead", () => {
    expect(decideMigration(down("4-d", true), appliedOutOfNameOrder)).toEqual({ kind: "refuse-target-not-applied", target: "4-d" });
  });

  it("changes nothing in a database newer than the code, but still tells its status", () => {
    const newer = compareSchema(["1-a"], ["1-a", "2-newer"]);
    const refusal = { kind: "refuse-newer-database", unknown: ["2-newer"] };
    for (const command of [{ kind: "up" }, downByOne, down("1-a", true)] as const) {
      expect(decideMigration(command, newer)).toEqual(refusal);
    }
    expect(decideMigration({ kind: "status" }, newer)).toEqual({ kind: "show-status" });
  });
});

describe("decideStart", () => {
  it("starts on a database holding every migration the code knows", () => {
    expect(decideStart(compareSchema(["1-a"], ["1-a"]))).toEqual({ start: true, unknown: [] });
  });

  it("starts on a newer database, telling what it doesn't know", () => {
    expect(decideStart(compareSchema(["1-a"], ["1-a", "2-newer"]))).toEqual({ start: true, unknown: ["2-newer"] });
  });

  it("doesn't start while a known migration is pending, even on a database with newer ones", () => {
    expect(decideStart(compareSchema(["1-a", "2-b"], ["1-a", "3-newer"]))).toEqual({ start: false, missing: ["2-b"] });
  });
});

describe("unknownMigrationsLine", () => {
  it("names one, keeping a name that holds a newline on the one line", () => {
    expect(unknownMigrationsLine(["2-newer\nLovekeep API listening"])).toBe(
      String.raw`The database holds 1 migration this server doesn't know: "2-newer\nLovekeep API listening"`,
    );
  });

  it("names three of many, with the count", () => {
    const many = ["a", "b", "c", ...Array.from({ length: 4_997 }, (_, i) => `later-${i}`)];

    expect(unknownMigrationsLine(many)).toBe(`The database holds 5000 migrations this server doesn't know: "a", "b", "c" and 4997 more`);
  });
});
