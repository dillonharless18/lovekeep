import { randomBytes } from "node:crypto";

export const freshStorageName = (prefix: string) => `${prefix}-${randomBytes(6).toString("hex")}`;
