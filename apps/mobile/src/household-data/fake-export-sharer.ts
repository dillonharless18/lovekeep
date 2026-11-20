import { err, ok } from "@kin/shared";
import type { ExportFile } from "./core";
import type { ExportSharer } from "./ports";

// Keeps every file the person was handed, for tests to read. It can be told
// that sharing isn't possible, as on a device without a share sheet.
export const makeFakeExportSharer = () => {
  const shared: ExportFile[] = [];
  let available = true;

  const sharer: ExportSharer = {
    share: async (file) => {
      if (!available) return err("share-failed");
      shared.push(file);
      return ok(undefined);
    },
  };

  return {
    ...sharer,
    shared: (): readonly ExportFile[] => [...shared],
    setAvailable: (value: boolean) => {
      available = value;
    },
  };
};
