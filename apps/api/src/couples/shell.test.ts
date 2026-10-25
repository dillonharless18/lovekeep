import { CoupleId } from "@huddle/shared";
import { describe, expect, it } from "vitest";
import type { Couple } from "./core";
import { makeFakeCouplesRepository } from "./fake-couples-repository";
import { makeCouples } from "./shell";

const alexAndSam: Couple = {
  id: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  members: [{ name: "Alex" }, { name: "Sam" }],
};

describe("getCouple", () => {
  it("returns the Couple's view when it exists", async () => {
    const couples = makeCouples({
      couplesRepository: makeFakeCouplesRepository([alexAndSam]),
    });

    expect(await couples.getCouple(alexAndSam.id)).toEqual({
      ok: true,
      value: { id: alexAndSam.id, memberNames: ["Alex", "Sam"] },
    });
  });

  it("reports couple-not-found for an unknown id", async () => {
    const couples = makeCouples({
      couplesRepository: makeFakeCouplesRepository(),
    });

    expect(
      await couples.getCouple(
        CoupleId.parse("0d4b9c7e-3f2a-4e8b-a1c5-9e6f7a8b2d34"),
      ),
    ).toEqual({ ok: false, error: "couple-not-found" });
  });
});
