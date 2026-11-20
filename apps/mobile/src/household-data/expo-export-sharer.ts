import { err, ok } from "@kin/shared";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { isExportFileName } from "./core";
import type { ExportSharer } from "./ports";

// Deletes a file if it's still there, quietly: a copy that can't be removed
// now is removed by the next clearLeftovers.
const removeQuietly = (file: File) => {
  try {
    if (file.exists) file.delete();
  } catch {
    // Left for clearLeftovers.
  }
};

// Exports an earlier share didn't get to delete, if the app was killed
// mid-share, say. Nothing else in the cache is touched.
const clearLeftovers = () => {
  for (const entry of Paths.cache.list()) {
    if (entry instanceof File && isExportFileName(entry.name)) removeQuietly(entry);
  }
};

// Writes the file to the app's cache, opens the iOS share sheet on it, then
// deletes it once the sheet closes: the export holds everything about the
// Household, so no copy stays behind unless the person saves one.
export const expoExportSharer: ExportSharer = {
  share: async ({ name, contents }) => {
    if (!(await Sharing.isAvailableAsync())) return err("share-failed");
    const file = new File(Paths.cache, name);
    try {
      clearLeftovers();
      file.create({ overwrite: true });
      await file.write(contents);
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
