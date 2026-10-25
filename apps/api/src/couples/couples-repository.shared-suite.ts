import { CoupleId } from "@huddle/shared";
import { describe, expect, it } from "vitest";
import type { Couple } from "./core";
import type { CouplesRepository } from "./ports";

// The single description of how any CouplesRepository behaves. Runs against
// the in-memory fake (fast suite) and the Postgres adapter (integration suite).
export const describeCouplesRepository = (
  name: string,
  makeRepository: () => Promise<CouplesRepository>,
) => {
  describe(`CouplesRepository: ${name}`, () => {
    const alexAndSam: Couple = {
      id: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      members: [{ name: "Alex" }, { name: "Sam" }],
    };

    it("finds a saved Couple by its id", async () => {
      const repository = await makeRepository();
      await repository.save(alexAndSam);

      expect(await repository.findById(alexAndSam.id)).toEqual(alexAndSam);
    });

    it("finds nothing for an unknown id", async () => {
      const repository = await makeRepository();

      expect(
        await repository.findById(
          CoupleId.parse("0d4b9c7e-3f2a-4e8b-a1c5-9e6f7a8b2d34"),
        ),
      ).toBeUndefined();
    });
  });
};
