import { err, ok } from "@lovekeep/shared";
import type { ExportFile } from "./core";
import { makeHold } from "../test-support/hold";
import type { ExportSharer } from "./ports";

export const makeFakeExportSharer = () => {
  const shared: ExportFile[] = [];
  let onDevice: readonly ExportFile[] = [];
  let available = true;
  let cutOff = false;
  const shares = makeHold();

  const sharer: ExportSharer = {
    share: async (file, isStillWanted) => {
      if (!available) return err("share-failed");
      await shares.released();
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
    holdShares: shares.hold,
  };
};
