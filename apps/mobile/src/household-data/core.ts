import type { HouseholdExport } from "@lovekeep/shared";
import type { QuestionAsked } from "../questions/core";
import type { LeftBehind } from "../recording/stages";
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

const losesARecording = (leftBehind: LeftBehind | undefined) => leftBehind === "upload" || leftBehind === "stop";

export const recordingStartedSince = (now: {
  readonly startedSincePressed: boolean;
  readonly recorderHoldsSomething: boolean;
  readonly leftBehind: LeftBehind | undefined;
}): boolean => now.startedSincePressed && (now.recorderHoldsSomething || losesARecording(now.leftBehind));

export type SessionEnding = "delete" | "sign-out" | "sign-in-again";

const ENDING_TITLES = {
  delete: "yourData.confirmTitle",
  "sign-out": "yourData.signOutQuestion",
  "sign-in-again": "yourData.signInAgainQuestion",
} as const satisfies Record<SessionEnding, string>;

const LOSSES = {
  "sign-out": {
    upload: "yourData.stillUploading",
    stop: "yourData.stillStopping",
    discard: "yourData.stillClearing",
    start: "yourData.stillStarting",
  },
  "sign-in-again": {
    upload: "yourData.uploadAfterSessionEnded",
    stop: "yourData.stopAfterSessionEnded",
    discard: "yourData.stillClearing",
    start: "yourData.stillStarting",
  },
} as const satisfies Record<Exclude<SessionEnding, "delete">, Record<LeftBehind, string>>;

type Loss = { readonly [Ending in keyof typeof LOSSES]: (typeof LOSSES)[Ending][LeftBehind] }[keyof typeof LOSSES];

export type EndingQuestion = {
  readonly asks: Extract<QuestionAsked, "delete-household" | "sign-out" | "sign-in-again">;
  readonly title: (typeof ENDING_TITLES)[SessionEnding];
  readonly text: "yourData.confirmBody" | Loss;
  readonly more?: "yourData.recordingDeletedToo";
};

export const questionBefore = (ending: SessionEnding, leftBehind: LeftBehind | undefined): EndingQuestion | undefined => {
  const title = ENDING_TITLES[ending];
  if (ending === "delete") {
    const question = { asks: "delete-household", title, text: "yourData.confirmBody" } as const;
    return losesARecording(leftBehind) ? { ...question, more: "yourData.recordingDeletedToo" } : question;
  }
  return leftBehind && { asks: ending, title, text: LOSSES[ending][leftBehind] };
};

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
