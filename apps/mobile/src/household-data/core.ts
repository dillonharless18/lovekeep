import type { HouseholdExport, HouseholdView } from "@lovekeep/shared";
import type { QuestionAsked } from "../questions/core";
import { losesARecording, type LeftBehind } from "../recording/stages";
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
  readonly leave: RequestFailure | "last-linked-member";
  readonly delete: RequestFailure | "other-member-linked" | "household-changed";
  readonly "sign-out": StayProblem;
};

export type YourDataAction = keyof ProblemsByAction;
type YourDataProblem = ProblemsByAction[YourDataAction];

export type YourDataFailure<Action extends YourDataAction = YourDataAction> = {
  readonly [Each in Action]: { readonly action: Each; readonly problem: ProblemsByAction[Each] };
}[Action];

export const backWaitsFor = (running: YourDataAction | undefined): boolean => running === "delete" || running === "leave";

export const recordingStartedSince = (now: {
  readonly startedSincePressed: boolean;
  readonly recorderHoldsSomething: boolean;
  readonly recordingKept: boolean;
  readonly leftBehind: LeftBehind | undefined;
}): boolean => now.startedSincePressed && (now.recorderHoldsSomething || now.recordingKept || losesARecording(now.leftBehind));

export type AtStake = LeftBehind | "kept";

export const atStakeFrom = (leftBehind: LeftBehind | undefined, recordingKept: boolean): AtStake | undefined =>
  leftBehind ?? (recordingKept ? "kept" : undefined);

export type AccountEnding = { readonly kind: "leave"; readonly partner: string } | { readonly kind: "delete" };

export const accountEndingIn = (household: HouseholdView | undefined): AccountEnding => {
  const partner = household?.members.find(({ linked, you }) => linked && !you);
  return partner ? { kind: "leave", partner: partner.name } : { kind: "delete" };
};

const ACCOUNT_CARDS = {
  leave: { title: "yourData.leaveTitle", body: "yourData.leaveCardBody", button: "yourData.leave" },
  delete: { title: "yourData.deleteTitle", body: "yourData.deleteBody", button: "yourData.delete" },
} as const satisfies Record<AccountEnding["kind"], { readonly title: string; readonly body: string; readonly button: string }>;

export type AccountCard = (typeof ACCOUNT_CARDS)[AccountEnding["kind"]] & {
  readonly values: { readonly partner?: string };
};

export const accountCardFor = (account: AccountEnding): AccountCard => ({
  ...ACCOUNT_CARDS[account.kind],
  values: account.kind === "leave" ? { partner: account.partner } : {},
});

export type SessionEnding = AccountEnding["kind"] | "sign-out" | "sign-in-again";

const ENDING_TITLES = {
  leave: "yourData.leaveQuestion",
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
    kept: "yourData.keptRecording",
  },
  "sign-in-again": {
    upload: "yourData.uploadAfterSessionEnded",
    stop: "yourData.stopAfterSessionEnded",
    discard: "yourData.stillClearing",
    start: "yourData.stillStarting",
    kept: "yourData.stopAfterSessionEnded",
  },
} as const satisfies Record<Exclude<SessionEnding, AccountEnding["kind"]>, Record<AtStake, string>>;

const ACCOUNT_QUESTIONS = {
  leave: { asks: "leave-household", text: "yourData.leaveBody" },
  delete: { asks: "delete-household", text: "yourData.confirmBody" },
} as const satisfies Record<AccountEnding["kind"], { readonly asks: QuestionAsked; readonly text: string }>;

type Loss = { readonly [Ending in keyof typeof LOSSES]: (typeof LOSSES)[Ending][AtStake] }[keyof typeof LOSSES];

export type EndingQuestion = {
  readonly asks: Extract<QuestionAsked, "leave-household" | "delete-household" | "sign-out" | "sign-in-again">;
  readonly title: (typeof ENDING_TITLES)[SessionEnding];
  readonly text: (typeof ACCOUNT_QUESTIONS)[AccountEnding["kind"]]["text"] | Loss;
  readonly more?: "yourData.recordingDeletedToo" | "yourData.keptRecordingDeletedToo";
};

export const questionBefore = (ending: SessionEnding, atStake: AtStake | undefined): EndingQuestion | undefined => {
  const title = ENDING_TITLES[ending];
  if (ending === "delete" || ending === "leave") {
    const question = { ...ACCOUNT_QUESTIONS[ending], title };
    if (atStake === "kept") return { ...question, more: "yourData.keptRecordingDeletedToo" };
    return losesARecording(atStake) ? { ...question, more: "yourData.recordingDeletedToo" } : question;
  }
  return atStake && { asks: ending, title, text: LOSSES[ending][atStake] };
};

type NextStep = "retry" | "sign-in-again";

const offers = {
  unreachable: { message: "common.unreachable", next: "retry" },
  "signed-out": { message: "yourData.signInAgainToDelete", next: "sign-in-again" },
  "rate-limited": { message: "yourData.exportRateLimited", next: "retry" },
  "share-failed": { message: "yourData.shareFailed", next: "retry" },
  "last-linked-member": { message: "yourData.partnerHasLeft", next: "retry" },
  "other-member-linked": { message: "yourData.partnerHasJoined", next: "retry" },
  "household-changed": { message: "yourData.householdChanged", next: "retry" },
} as const satisfies Readonly<Record<YourDataProblem, { message: string; next: NextStep }>>;

const signOutRateLimited = { ...offers["rate-limited"], message: "yourData.signOutRateLimited" } as const;
const signedOutBeforeLeaving = { ...offers["signed-out"], message: "yourData.signInAgainToLeave" } as const;

export type FailureOffer = {
  readonly message:
    | (typeof offers)[YourDataProblem]["message"]
    | (typeof signOutRateLimited)["message"]
    | (typeof signedOutBeforeLeaving)["message"];
  readonly next: NextStep;
};

export const failureOffer = <Action extends YourDataAction>(failure: YourDataFailure<Action>): FailureOffer => {
  if (failure.action === "sign-out" && failure.problem === "rate-limited") return signOutRateLimited;
  if (failure.action === "leave" && failure.problem === "signed-out") return signedOutBeforeLeaving;
  return offers[failure.problem];
};
