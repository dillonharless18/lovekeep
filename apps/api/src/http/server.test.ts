import { CoupleId, CoupleView } from "@huddle/shared";
import { describe, expect, it } from "vitest";
import type { Couple } from "../couples/core";
import { makeFakeCouplesRepository } from "../couples/fake-couples-repository";
import { makeCouples } from "../couples/shell";
import { buildServer } from "./server";

const alexAndSam: Couple = {
  id: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  members: [{ name: "Alex" }, { name: "Sam" }],
};

const serverWith = (seed: readonly Couple[]) =>
  buildServer({
    couples: makeCouples({
      couplesRepository: makeFakeCouplesRepository(seed),
    }),
  });

describe("GET /couples/:coupleId", () => {
  it("returns the Couple's view", async () => {
    const response = await serverWith([alexAndSam]).inject({
      method: "GET",
      url: `/couples/${alexAndSam.id}`,
    });

    expect(response.statusCode).toBe(200);
    expect(CoupleView.parse(response.json())).toEqual({
      id: alexAndSam.id,
      memberNames: ["Alex", "Sam"],
    });
  });

  it("returns 404 for an unknown Couple", async () => {
    const response = await serverWith([]).inject({
      method: "GET",
      url: "/couples/0d4b9c7e-3f2a-4e8b-a1c5-9e6f7a8b2d34",
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "couple-not-found" });
  });

  it("returns 400 for a malformed Couple id", async () => {
    const response = await serverWith([alexAndSam]).inject({
      method: "GET",
      url: "/couples/not-a-uuid",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "invalid-couple-id" });
  });
});
