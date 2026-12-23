import { joinCodeFrom, JOIN_CODE_LENGTH } from "./household-invites-core";
import type { JoinCodeGenerator } from "./ports";

export const makeFakeJoinCodeGenerator = (): JoinCodeGenerator => {
  let issued = 0;
  return { newJoinCode: () => joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(++issued)) };
};
