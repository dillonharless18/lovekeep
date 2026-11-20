import type { Result } from "@kin/shared";
import type { ExportFile } from "./core";

// Hands a file to the person through the phone's share sheet, so they can
// save it to Files, AirDrop it or send it on. It resolves once the sheet
// closes, whether or not they shared it, and leaves no copy on the device.
export type ExportSharer = {
  readonly share: (file: ExportFile) => Promise<Result<void, "share-failed">>;
};
