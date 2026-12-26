import type { Result } from "@lovekeep/shared";

export type JoinCodeSharer = {
  readonly share: (message: string) => Promise<Result<void, "share-failed">>;
};
