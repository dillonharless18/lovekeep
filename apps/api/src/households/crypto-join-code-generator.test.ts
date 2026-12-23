import { expect, it } from "vitest";
import { makeCryptoJoinCodeGenerator } from "./crypto-join-code-generator";
import { formatJoinCode } from "./household-invites-core";

it("makes a different well-formed join code each time", () => {
  const { newJoinCode } = makeCryptoJoinCodeGenerator();
  const joinCodes = Array.from({ length: 100 }, () => formatJoinCode(newJoinCode()));

  expect(new Set(joinCodes).size).toBe(100);
  expect(joinCodes.every((joinCode) => /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(joinCode))).toBe(true);
});
