import {
  CoupleChanges,
  CoupleSetup,
  err,
  ok,
  type CoupleView,
  type Language,
  type MemberView,
  type Result,
} from "@kin/shared";
import type { z } from "zod";

export type CoupleFormValues = {
  readonly yourName: string;
  readonly partnerName: string;
  readonly partnerEmail: string;
  readonly language: Language;
};

// Catalog keys for what the form tells the person when it can't save.
export type CoupleFormProblem =
  | "couple.namesRequired"
  | "couple.nameTooLong"
  | "couple.emailInvalid"
  | "common.unreachable";

const problemWith = (issues: readonly z.core.$ZodIssue[]): CoupleFormProblem => {
  if (issues.some((issue) => issue.path[0] === "partnerEmail")) return "couple.emailInvalid";
  if (issues.some((issue) => issue.code === "too_big")) return "couple.nameTooLong";
  return "couple.namesRequired";
};

const isBlank = (text: string) => text.trim() === "";

// A blank email field at setup means the partner has no email.
export const setupFrom = (values: CoupleFormValues): Result<CoupleSetup, CoupleFormProblem> => {
  const setup = CoupleSetup.safeParse({
    yourName: values.yourName,
    partnerName: values.partnerName,
    ...(isBlank(values.partnerEmail) ? {} : { partnerEmail: values.partnerEmail }),
    language: values.language,
  });
  return setup.success ? ok(setup.data) : err(problemWith(setup.error.issues));
};

// An emptied email field when editing removes the partner's email.
export const changesFrom = (values: CoupleFormValues): Result<CoupleChanges, CoupleFormProblem> => {
  const changes = CoupleChanges.safeParse({
    yourName: values.yourName,
    partnerName: values.partnerName,
    partnerEmail: isBlank(values.partnerEmail) ? null : values.partnerEmail,
  });
  return changes.success ? ok(changes.data) : err(problemWith(changes.error.issues));
};

export const youAndPartner = (
  couple: CoupleView,
): { readonly you: MemberView; readonly partner: MemberView } => {
  const [first, second] = couple.members;
  return first.you ? { you: first, partner: second } : { you: second, partner: first };
};
