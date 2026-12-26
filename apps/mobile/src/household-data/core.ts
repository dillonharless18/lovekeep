import type { HouseholdExport } from "@lovekeep/shared";
import { isSessionHeld, type RequestFailure, type SessionState, type StayProblem } from "../session/core";

export type ExportFile = {
  readonly name: string;
  readonly contents: string;
};

const EXPORT_FILE_PREFIX = "lovekeep-export-";
const EXPORT_FILE_EXTENSION = ".json";
const EXPORT_DAY = /^\d{4}-\d{2}-\d{2}$/;

const exportFileName = (day: string) => `${EXPORT_FILE_PREFIX}${day}${EXPORT_FILE_EXTENSION}`;

export const exportFileFor = (exported: HouseholdExport): ExportFile => ({
  name: exportFileName(exported.exportedAt.slice(0, "YYYY-MM-DD".length)),
  contents: `${JSON.stringify(exported, null, 2)}\n`,
});

export type ExportDecision =
  | { readonly kind: "share"; readonly file: ExportFile }
  | { readonly kind: "drop" };

export const afterExported = (
  held: SessionState,
  sessionToken: string,
  exported: HouseholdExport,
): ExportDecision =>
  isSessionHeld(held, sessionToken) ? { kind: "share", file: exportFileFor(exported) } : { kind: "drop" };

export const isExportFileName = (name: string): boolean =>
  name.startsWith(EXPORT_FILE_PREFIX) &&
  name.endsWith(EXPORT_FILE_EXTENSION) &&
  EXPORT_DAY.test(name.slice(EXPORT_FILE_PREFIX.length, -EXPORT_FILE_EXTENSION.length));

export type ProblemsByAction = {
  readonly export: StayProblem | "share-failed";
  readonly delete: RequestFailure;
  readonly "sign-out": StayProblem;
};

export type YourDataAction = keyof ProblemsByAction;
type YourDataProblem = ProblemsByAction[YourDataAction];

export type YourDataFailure<Action extends YourDataAction = YourDataAction> = {
  readonly [Each in Action]: { readonly action: Each; readonly problem: ProblemsByAction[Each] };
}[Action];

export const backWaitsFor = (running: YourDataAction | undefined): boolean => running === "delete";

export type AfterSignOutPressed = "ask" | "sign-out";

export const afterSignOutPressed = (uploadIsUnderWay: boolean): AfterSignOutPressed =>
  uploadIsUnderWay ? "ask" : "sign-out";

type NextStep = "retry" | "sign-in-again";

const offers = {
  unreachable: { message: "common.unreachable", next: "retry" },
  "signed-out": { message: "yourData.signInAgainToDelete", next: "sign-in-again" },
  "rate-limited": { message: "yourData.exportRateLimited", next: "retry" },
  "share-failed": { message: "yourData.shareFailed", next: "retry" },
} as const satisfies Readonly<Record<YourDataProblem, { message: string; next: NextStep }>>;

const signOutRateLimited = { ...offers["rate-limited"], message: "yourData.signOutRateLimited" } as const;

export type FailureOffer = {
  readonly message: (typeof offers)[YourDataProblem]["message"] | (typeof signOutRateLimited)["message"];
  readonly next: NextStep;
};

export const failureOffer = <Action extends YourDataAction>(failure: YourDataFailure<Action>): FailureOffer =>
  failure.action === "sign-out" && failure.problem === "rate-limited" ? signOutRateLimited : offers[failure.problem];
