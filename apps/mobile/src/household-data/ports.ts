import type { Result } from "@lovekeep/shared";
import type { ExportFile } from "./core";

export type ExportSharer = {
  readonly share: (file: ExportFile, isStillWanted: () => boolean) => Promise<Result<void, "share-failed">>;
  readonly clearLeftovers: () => Promise<void>;
};
