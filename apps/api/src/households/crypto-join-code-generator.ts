import { JOIN_CODE_LENGTH, joinCodeFrom } from "@kin/shared";
import { randomBytes } from "node:crypto";
import type { JoinCodeGenerator } from "./ports";

export const makeCryptoJoinCodeGenerator = (): JoinCodeGenerator => ({
  newJoinCode: () => joinCodeFrom(randomBytes(JOIN_CODE_LENGTH)),
});
