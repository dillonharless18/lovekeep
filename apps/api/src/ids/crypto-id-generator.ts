import { CoupleId, MemberId } from "@kin/shared";
import { randomUUID } from "node:crypto";
import type { IdGenerator } from "./ports";

export const makeCryptoIdGenerator = (): IdGenerator => ({
  newCoupleId: () => CoupleId.parse(randomUUID()),
  newMemberId: () => MemberId.parse(randomUUID()),
});
