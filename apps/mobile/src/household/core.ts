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

// A Household of two partners, as the signed-in viewer sees it.
export type Couple = { readonly you: MemberView; readonly partner: MemberView };

// The parts of a validation issue the form needs.
type Issue = { readonly code: string; readonly path: readonly PropertyKey[] };

const problemWith = (issues: readonly Issue[]): HouseholdFormProblem => {
  if (issues.some((issue) => issue.path.at(-1) === "email")) return "household.emailInvalid";
  if (issues.some((issue) => issue.code === "too_big")) return "household.nameTooLong";
  return "household.namesRequired";
};

const isBlank = (text: string) => text.trim() === "";

// The form serves a couple: you, plus your partner as the one other Member.
// A blank email field at setup means the partner has no email.
export const setupFrom = (values: HouseholdFormValues): Result<HouseholdSetup, HouseholdFormProblem> => {
  const setup = HouseholdSetup.safeParse({
    yourName: values.yourName,
    otherMembers: [
      {
        name: values.partnerName,
        ...(isBlank(values.partnerEmail) ? {} : { email: values.partnerEmail }),
      },
    ],
    language: values.language,
  });
  return setup.success ? ok(setup.data) : err(problemWith(setup.error.issues));
};

// The edit names each Member by id. An emptied email field removes the
// partner's email.
export const changesFrom = (
  values: HouseholdFormValues,
  couple: Couple,
): Result<HouseholdChanges, HouseholdFormProblem> => {
  const changes = HouseholdChanges.safeParse({
    members: [
      { id: couple.you.id, name: values.yourName },
      {
        id: couple.partner.id,
        name: values.partnerName,
        email: isBlank(values.partnerEmail) ? null : values.partnerEmail,
      },
    ],
  });
  return changes.success ? ok(changes.data) : err(problemWith(changes.error.issues));
};

// The Household as these screens show it: you and your partner. A Household
// of anything other than you plus one other Member means the API sent
// something these screens can't make sense of, so they fail loudly.
export const youAndPartner = (household: HouseholdView): Couple => {
  const [you, ...others] = household.members.filter((member) => member.you);
  if (!you || others.length > 0) throw new Error("Exactly one Member must be you");
  const [partner, ...more] = household.members.filter((member) => !member.you);
  if (!partner || more.length > 0) throw new Error("These screens serve a Household of two");
  return { you, partner };
};
