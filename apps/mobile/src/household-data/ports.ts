import type { Result } from "@kin/shared";
import type { ExportFile } from "./core";

// Hands a file to the person through the phone's share sheet, so they can
// save it to Files, AirDrop it or send it on.
export type ExportSharer = {
  // Resolves once the sheet closes, whether or not they shared it, and keeps
  // no copy on the device.
  readonly share: (file: ExportFile) => Promise<Result<void, "share-failed">>;
  // Removes any copy an earlier share left on the device, if the app was
  // killed mid-share, say. Run when the phone signs out, which includes
  // after the Household is deleted.
  readonly clearLeftovers: () => Promise<void>;
};
