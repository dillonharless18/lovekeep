import { randomBytes } from "node:crypto";
import type { TokenGenerator } from "./ports";

// 256 random bits: unguessable, and long enough that the stored SHA-256 hash
// needs no salt.
export const makeCryptoTokenGenerator = (): TokenGenerator => ({
  newToken: () => randomBytes(32).toString("base64url"),
});
