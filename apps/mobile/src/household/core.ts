import {
  HouseholdChanges,
  HouseholdSetup,
  TimeZone,
  err,
  ok,
  type HouseholdView,
  type Language,
  type MemberView,
  type Result,
} from "@lovekeep/shared";

export type HouseholdFormValues = {
  readonly yourName: string;
  readonly yourEmail: string;
  readonly partnerName: string;
  readonly partnerEmail: string;
  readonly language: Language;
};

export type HouseholdFormProblem =
  | "household.namesRequired"
  | "household.nameTooLong"
  | "household.nameInvalid"
  | "household.emailInvalid"
  | "household.timeZoneUnknown"
  | "common.unreachable";

export type YouAndPartner = { readonly you: MemberView; readonly partner: MemberView };

type Issue = { readonly code: string; readonly path: readonly PropertyKey[] };

const problemWith = (issues: readonly Issue[]): HouseholdFormProblem => {
  if (issues.some((issue) => issue.path.at(-1) === "email")) return "household.emailInvalid";
  if (issues.some((issue) => issue.code === "too_big")) return "household.nameTooLong";
  if (issues.some((issue) => issue.code === "too_small")) return "household.namesRequired";
  if (issues.some((issue) => issue.code === "custom")) return "household.nameInvalid";
  return "household.namesRequired";
};

const isBlank = (text: string) => text.trim() === "";

export const setupFrom = (
  values: HouseholdFormValues,
  deviceTimeZone: string,
): Result<HouseholdSetup, HouseholdFormProblem> => {
  const timeZone = TimeZone.safeParse(deviceTimeZone);
  if (!timeZone.success) return err("household.timeZoneUnknown");
  const setup = HouseholdSetup.safeParse({
    yourName: values.yourName,
    ...(isBlank(values.yourEmail) ? {} : { yourEmail: values.yourEmail }),
    otherMembers: [
      {
        name: values.partnerName,
        ...(isBlank(values.partnerEmail) ? {} : { email: values.partnerEmail }),
      },
    ],
    language: values.language,
    timeZone: timeZone.data,
  });
  return setup.success ? ok(setup.data) : err(problemWith(setup.error.issues));
};

export const changesFrom = (
  values: HouseholdFormValues,
  { you, partner }: YouAndPartner,
): Result<HouseholdChanges, HouseholdFormProblem> => {
  const yourEmail = isBlank(values.yourEmail)
    ? you.email === undefined
      ? {}
      : { email: null }
    : { email: values.yourEmail };
  const changes = HouseholdChanges.safeParse({
    members: [
      { id: you.id, name: values.yourName, ...yourEmail },
      {
        id: partner.id,
        name: values.partnerName,
        email: isBlank(values.partnerEmail) ? null : values.partnerEmail,
      },
    ],
  });
  return changes.success ? ok(changes.data) : err(problemWith(changes.error.issues));
};

export const youAndPartner = (household: HouseholdView): YouAndPartner => {
  const [you, ...others] = household.members.filter((member) => member.you);
  if (!you || others.length > 0) throw new Error("Exactly one Member must be you");
  const [partner, ...more] = household.members.filter((member) => !member.you);
  if (!partner || more.length > 0) throw new Error("These screens serve a Household of two");
  return { you, partner };
};

export type AfterEditSaved = { readonly kind: "leave" } | { readonly kind: "stay" };

export const afterEditSaved = ({ isFocused }: { readonly isFocused: boolean }): AfterEditSaved =>
  isFocused ? { kind: "leave" } : { kind: "stay" };
