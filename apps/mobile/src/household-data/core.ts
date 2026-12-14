import type { HouseholdExport } from "@kin/shared";

export type ExportFile = {
  readonly name: string;
  readonly contents: string;
};

const EXPORT_FILE_PREFIX = "kin-export-";
const EXPORT_FILE_EXTENSION = ".json";
const EXPORT_DAY = /^\d{4}-\d{2}-\d{2}$/;

const exportFileName = (day: string) => `${EXPORT_FILE_PREFIX}${day}${EXPORT_FILE_EXTENSION}`;

export const exportFileFor = (exported: HouseholdExport): ExportFile => ({
  name: exportFileName(exported.exportedAt.slice(0, "YYYY-MM-DD".length)),
  contents: `${JSON.stringify(exported, null, 2)}\n`,
});

export const isExportFileName = (name: string): boolean =>
  name.startsWith(EXPORT_FILE_PREFIX) &&
  name.endsWith(EXPORT_FILE_EXTENSION) &&
  EXPORT_DAY.test(name.slice(EXPORT_FILE_PREFIX.length, -EXPORT_FILE_EXTENSION.length));

export type YourDataAction = "export" | "delete" | "sign-out";
export type YourDataProblem = "unreachable" | "rate-limited" | "share-failed" | "signed-out";

const problems = {
  unreachable: "common.unreachable",
  "signed-out": "yourData.signInAgainToDelete",
  "rate-limited": "yourData.exportRateLimited",
  "share-failed": "yourData.shareFailed",
} as const satisfies Readonly<Record<YourDataProblem, string>>;

const messageFor = (action: YourDataAction, problem: YourDataProblem) =>
  action === "sign-out" && problem === "rate-limited" ? "yourData.signOutRateLimited" : problems[problem];

export type FailureOffer = {
  readonly message: ReturnType<typeof messageFor>;
  readonly next: "retry" | "sign-in-again";
};

export const failureOffer = (action: YourDataAction, problem: YourDataProblem): FailureOffer => ({
  message: messageFor(action, problem),
  next: problem === "signed-out" ? "sign-in-again" : "retry",
});
