import {
  HouseholdChanges,
  HouseholdSetup,
  err,
  ok,
  type HouseholdView,
  type Language,
  type MemberView,
  type Result,
} from "@kin/shared";

export type HouseholdFormValues = {
  readonly yourName: string;
  readonly partnerName: string;
  readonly partnerEmail: string;
  readonly language: Language;
};

// Catalog keys for what the form tells the person when it can't save.
export type HouseholdFormProblem =
  | "household.namesRequired"
  | "household.nameTooLong"
  | "household.emailInvalid"
  | "common.unreachable";

// The parts of a validation issue the form needs.
type Issue = { readonly code: string; readonly path: readonly PropertyKey[] };

const problemWith = (issues: readonly Issue[]): HouseholdFormProblem => {
  if (issues.some((issue) => issue.path[0] === "partnerEmail")) return "household.emailInvalid";
  if (issues.some((issue) => issue.code === "too_big")) return "household.nameTooLong";
  return "household.namesRequired";
};

const isBlank = (text: string) => text.trim() === "";

// A blank email field at setup means the partner has no email.
export const setupFrom = (values: HouseholdFormValues): Result<HouseholdSetup, HouseholdFormProblem> => {
  const setup = HouseholdSetup.safeParse({
    yourName: values.yourName,
    partnerName: values.partnerName,
    ...(isBlank(values.partnerEmail) ? {} : { partnerEmail: values.partnerEmail }),
    language: values.language,
  });
  return setup.success ? ok(setup.data) : err(problemWith(setup.error.issues));
};

// An emptied email field when editing removes the partner's email.
export const changesFrom = (values: HouseholdFormValues): Result<HouseholdChanges, HouseholdFormProblem> => {
  const changes = HouseholdChanges.safeParse({
    yourName: values.yourName,
    partnerName: values.partnerName,
    partnerEmail: isBlank(values.partnerEmail) ? null : values.partnerEmail,
  });
  return changes.success ? ok(changes.data) : err(problemWith(changes.error.issues));
};

// Exactly one Member is the viewer. Anything else means the API sent a Household
// this screen can't make sense of, so it fails loudly.
export const youAndPartner = (
  household: HouseholdView,
): { readonly you: MemberView; readonly partner: MemberView } => {
  const [first, second] = household.members;
  if (first.you === second.you) throw new Error("Exactly one Member must be you");
  return first.you ? { you: first, partner: second } : { you: second, partner: first };
};
