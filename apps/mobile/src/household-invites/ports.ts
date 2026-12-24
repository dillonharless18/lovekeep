import type { Result } from "@kin/shared";

export type JoinCodeSharer = {
  readonly share: (message: string) => Promise<Result<void, "share-failed">>;
};
