import type { Result } from "@kin/shared";
import type { ExportFile } from "./core";

export type ExportSharer = {
  readonly share: (file: ExportFile) => Promise<Result<void, "share-failed">>;
  readonly clearLeftovers: () => Promise<void>;
};
