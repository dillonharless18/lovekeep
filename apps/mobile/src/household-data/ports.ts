import type { Result } from "@kin/shared";
import type { ExportFile } from "./core";

export type ExportSharer = {
  readonly share: (file: ExportFile, isStillWanted: () => boolean) => Promise<Result<void, "share-failed">>;
  readonly clearLeftovers: () => Promise<void>;
};
