import { describe, expect, it } from "vitest";
import { compareSchema, migrateCommandFrom, refusalOf } from "./schema-core";

describe("compareSchema", () => {
  it("tells applied, pending and unknown migrations apart, wherever a pending one falls", () => {
    expect(compareSchema(["1-a", "2-b", "3-c"], ["1-a", "3-c", "4-newer"])).toEqual({
      applied: ["1-a", "3-c"],
      pending: ["2-b"],
      unknown: ["4-newer"],
    });
  });
});

describe("migrateCommandFrom", () => {
  it.each([
    [["up"], { kind: "up" }],
    [["status"], { kind: "status" }],
    [["down"], { kind: "down" }],
    [["down", "1-a"], { kind: "down", backTo: "1-a" }],
  ])("reads %j", (args, command) => {
    expect(migrateCommandFrom(args)).toEqual(command);
  });

  it.each([[[]], [["sideways"]], [["up", "1-a"]], [["status", "1-a"]], [["down", "1-a", "2-b"]]])("refuses %j", (args) => {
    expect(migrateCommandFrom(args)).toBeUndefined();
  });
});

describe("refusalOf", () => {
  const schema = compareSchema(["1-a", "2-b"], ["1-a"]);
  const newer = compareSchema(["1-a"], ["1-a", "2-newer"]);

  it("lets a command through when the code knows every applied migration", () => {
    expect(refusalOf({ kind: "up" }, schema)).toBeUndefined();
    expect(refusalOf({ kind: "down" }, schema)).toBeUndefined();
    expect(refusalOf({ kind: "down", backTo: "1-a" }, schema)).toBeUndefined();
  });

  it("refuses to go down to a migration that isn't applied, which would go up instead", () => {
    expect(refusalOf({ kind: "down", backTo: "2-b" }, schema)).toEqual({ reason: "target-not-applied", target: "2-b" });
  });

  it("changes nothing in a database newer than the code, but still tells its status", () => {
    const refusal = { reason: "database-is-newer", unknown: ["2-newer"] };
    expect(refusalOf({ kind: "up" }, newer)).toEqual(refusal);
    expect(refusalOf({ kind: "down" }, newer)).toEqual(refusal);
    expect(refusalOf({ kind: "status" }, newer)).toBeUndefined();
  });
});
