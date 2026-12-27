import { err, ok } from "@lovekeep/shared";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { isExportFileName } from "./core";
import type { ExportSharer } from "./ports";

const removeQuietly = (file: File) => {
  try {
    if (file.exists) file.delete();
  } catch {
    // Left for clearLeftovers.
  }
};

const clearLeftovers = () => {
  for (const entry of Paths.cache.list()) {
    if (entry instanceof File && isExportFileName(entry.name)) removeQuietly(entry);
  }
};

// The export holds everything about the Household, so no copy stays behind
// unless the person saves one.
export const expoExportSharer: ExportSharer = {
  share: async ({ name, contents }, isStillWanted) => {
    if (!(await Sharing.isAvailableAsync())) return err("share-failed");
    const file = new File(Paths.cache, name);
    try {
      clearLeftovers();
      file.create({ overwrite: true });
      await file.write(contents);
      if (!isStillWanted()) return ok(undefined);
      // public.json makes iOS offer apps that open JSON; mimeType covers Android.
      await Sharing.shareAsync(file.uri, { UTI: "public.json", mimeType: "application/json" });
      return ok(undefined);
    } catch {
      return err("share-failed");
    } finally {
      removeQuietly(file);
    }
  },

  clearLeftovers: async () => {
    try {
      clearLeftovers();
    } catch {
      // The cache couldn't be read; the next share or sign-out tries again.
    }
  },
};
