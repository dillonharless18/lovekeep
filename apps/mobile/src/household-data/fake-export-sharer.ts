import { err, ok } from "@lovekeep/shared";
import type { ExportFile } from "./core";
import type { ExportSharer } from "./ports";

export const makeFakeExportSharer = () => {
  const shared: ExportFile[] = [];
  let onDevice: readonly ExportFile[] = [];
  let available = true;
  let cutOff = false;
  let held = Promise.resolve();

  const sharer: ExportSharer = {
    share: async (file, isStillWanted) => {
      if (!available) return err("share-failed");
      await held;
      if (!isStillWanted()) return ok(undefined);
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
    holdShares: () => {
      let release = () => {};
      held = new Promise<void>((released) => (release = released));
      return () => release();
    },
  };
};
