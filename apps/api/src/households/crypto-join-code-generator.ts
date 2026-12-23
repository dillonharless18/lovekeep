import { JOIN_CODE_LENGTH } from "@kin/shared";
import { randomBytes } from "node:crypto";
import { joinCodeFrom } from "./household-invites-core";
import type { JoinCodeGenerator } from "./ports";

export const makeCryptoJoinCodeGenerator = (): JoinCodeGenerator => ({
  newJoinCode: () => joinCodeFrom(randomBytes(JOIN_CODE_LENGTH)),
});
