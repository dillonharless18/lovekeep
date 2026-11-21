import type { HouseholdExport } from "@kin/shared";

// A file the person keeps: a name and its text.
export type ExportFile = {
  readonly name: string;
  readonly contents: string;
};

// The one place an export's file name is spelled out: the prefix and
// extension around the day it was exported.
const EXPORT_FILE_PREFIX = "kin-export-";
const EXPORT_FILE_EXTENSION = ".json";
const EXPORT_DAY = /^\d{4}-\d{2}-\d{2}$/;

const exportFileName = (day: string) => `${EXPORT_FILE_PREFIX}${day}${EXPORT_FILE_EXTENSION}`;

// The Household's export as a JSON file. Its name carries the day it was
// exported (in UTC, as the API stamps it), so exports taken on different days
// don't overwrite each other wherever the person saves them. The file is laid
// out for a person to read.
export const exportFileFor = (exported: HouseholdExport): ExportFile => ({
  name: exportFileName(exported.exportedAt.slice(0, "YYYY-MM-DD".length)),
  contents: `${JSON.stringify(exported, null, 2)}\n`,
});

// Whether a file is one of these exports, such as one left in the cache by an
// export the app didn't finish cleaning up after.
export const isExportFileName = (name: string): boolean =>
  name.startsWith(EXPORT_FILE_PREFIX) &&
  name.endsWith(EXPORT_FILE_EXTENSION) &&
  EXPORT_DAY.test(name.slice(EXPORT_FILE_PREFIX.length, -EXPORT_FILE_EXTENSION.length));
