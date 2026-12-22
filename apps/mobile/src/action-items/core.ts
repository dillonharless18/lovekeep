import type { ActionItemErrors } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type ListActionItemsError = ActionItemErrors["list"] | RequestFailure;
export type AddActionItemError = ActionItemErrors["add"] | RequestFailure;
export type MarkActionItemDoneError = ActionItemErrors["markDone"] | RequestFailure;
export type ReopenActionItemError = ActionItemErrors["reopen"] | RequestFailure;
