import { expect, it } from "vitest";
import { PhoneId } from "./phones";

it("reads one phone's id the same whichever case it's written in", () => {
  expect(PhoneId.parse("A1B2C3D4-E5F6-4A7B-8C9D-0E1F2A3B4C5D")).toBe(PhoneId.parse("a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d"));
});
