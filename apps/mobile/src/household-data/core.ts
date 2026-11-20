import type { HouseholdExport } from "@kin/shared";

// A file the person keeps: a name and its text.
export type ExportFile = {
  readonly name: string;
  readonly contents: string;
};

// The Household's export as a JSON file. Its name carries the day it was
// exported (in UTC, as the API stamps it), so exports taken on different days
// don't overwrite each other wherever the person saves them. The file is laid
// out for a person to read.
// Whether a file is one of these exports, such as one left in the cache by
// an export the app didn't finish cleaning up after.
export const isExportFileName = (name: string): boolean =>
  /^kin-export-\d{4}-\d{2}-\d{2}\.json$/.test(name);

export const exportFileFor = (exported: HouseholdExport): ExportFile => ({
  name: `kin-export-${exported.exportedAt.slice(0, "YYYY-MM-DD".length)}.json`,
  contents: `${JSON.stringify(exported, null, 2)}\n`,
});
