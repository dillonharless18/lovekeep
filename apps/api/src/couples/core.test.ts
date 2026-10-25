import { CoupleId } from "@huddle/shared";
import { describe, expect, it } from "vitest";
import { toCoupleView } from "./core";

describe("toCoupleView", () => {
  it("lists both Members' names in order", () => {
    const id = CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");

    expect(
      toCoupleView({ id, members: [{ name: "Alex" }, { name: "Sam" }] }),
    ).toEqual({ id, memberNames: ["Alex", "Sam"] });
  });
});
