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
export const exportFileFor = (exported: HouseholdExport): ExportFile => ({
  name: `kin-export-${exported.exportedAt.slice(0, "YYYY-MM-DD".length)}.json`,
  contents: `${JSON.stringify(exported, null, 2)}\n`,
});
