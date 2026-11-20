import { err, ok } from "@kin/shared";
import type { ExportFile } from "./core";
import type { ExportSharer } from "./ports";

// Keeps every file the person was handed, and the copies still on the
// device, for tests to read. It can be told that sharing isn't possible, as
// on a device without a share sheet, or that a share is cut off before its
// copy is removed, as when the app is killed mid-share.
export const makeFakeExportSharer = () => {
  const shared: ExportFile[] = [];
  let onDevice: readonly ExportFile[] = [];
  let available = true;
  let cutOff = false;

  const sharer: ExportSharer = {
    share: async (file) => {
      if (!available) return err("share-failed");
      shared.push(file);
      if (cutOff) onDevice = [...onDevice, file];
      return ok(undefined);
    },
    clearLeftovers: async () => {
      onDevice = [];
    },
  };

  return {
    ...sharer,
    shared: (): readonly ExportFile[] => [...shared],
    // Export copies still on the device.
    leftovers: (): readonly ExportFile[] => onDevice,
    setAvailable: (value: boolean) => {
      available = value;
    },
    cutOffShares: () => {
      cutOff = true;
    },
  };
};
