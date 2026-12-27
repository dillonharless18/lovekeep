import { JOIN_CODE_LENGTH, joinCodeFrom } from "@lovekeep/shared";
import type { JoinCodeGenerator } from "./ports";

export const makeFakeJoinCodeGenerator = (): JoinCodeGenerator => {
  let issued = 0;
  return { newJoinCode: () => joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(++issued)) };
};
