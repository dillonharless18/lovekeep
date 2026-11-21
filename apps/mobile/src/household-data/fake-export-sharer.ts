import { err, ok } from "@kin/shared";
import type { ExportFile } from "./core";
import type { ExportSharer } from "./ports";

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
    leftovers: (): readonly ExportFile[] => onDevice,
    setAvailable: (value: boolean) => {
      available = value;
    },
    cutOffShares: () => {
      cutOff = true;
    },
  };
};
