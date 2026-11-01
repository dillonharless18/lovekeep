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

// The parts of a validation issue the form needs.
type Issue = { readonly code: string; readonly path: readonly PropertyKey[] };

const problemWith = (issues: readonly Issue[]): CoupleFormProblem => {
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

// Exactly one Member is the viewer. Anything else means the API sent a Couple
// this screen can't make sense of, so it fails loudly.
export const youAndPartner = (
  couple: CoupleView,
): { readonly you: MemberView; readonly partner: MemberView } => {
  const [first, second] = couple.members;
  if (first.you === second.you) throw new Error("Exactly one Member must be you");
  return first.you ? { you: first, partner: second } : { you: second, partner: first };
};
