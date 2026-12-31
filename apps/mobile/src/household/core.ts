import {
  HouseholdChanges,
  HouseholdSetup,
  TimeZone,
  err,
  ok,
  type HouseholdView,
  type Language,
  type MemberId,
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

export type HouseholdFormEdits = {
  readonly heldBefore: Partial<HouseholdFormValues>;
  readonly typed: Partial<HouseholdFormValues>;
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

export const NO_EDITS: HouseholdFormEdits = { heldBefore: {}, typed: {} };

export const withEdit = <Field extends keyof HouseholdFormValues>(
  edits: HouseholdFormEdits,
  held: HouseholdFormValues,
  field: Field,
  value: HouseholdFormValues[Field],
): HouseholdFormEdits => ({
  heldBefore: { [field]: held[field], ...edits.heldBefore },
  typed: { ...edits.typed, [field]: value },
});

export const valuesShown = (held: HouseholdFormValues, { typed }: HouseholdFormEdits): HouseholdFormValues => ({
  ...held,
  ...typed,
});

const sameOnceSaved = (one: string | undefined, other: string | undefined) => one?.trim() === other?.trim();

const only = (
  fields: readonly (keyof HouseholdFormValues)[],
  values: Partial<HouseholdFormValues>,
): Partial<HouseholdFormValues> => Object.fromEntries(fields.map((field) => [field, values[field]]));

export const editsNotYetHeld = (edits: HouseholdFormEdits, held: HouseholdFormValues): HouseholdFormEdits => {
  const typedFields = Object.keys(edits.typed) as (keyof HouseholdFormValues)[];
  const fieldsLeft = typedFields.filter((field) => edits.typed[field] !== held[field]);
  const heldButForSpaces = fieldsLeft.filter(
    (field) => sameOnceSaved(edits.typed[field], held[field]) && edits.heldBefore[field] !== held[field],
  );
  if (fieldsLeft.length === typedFields.length && heldButForSpaces.length === 0) return edits;
  return {
    heldBefore: { ...only(fieldsLeft, edits.heldBefore), ...only(heldButForSpaces, held) },
    typed: only(fieldsLeft, edits.typed),
  };
};

const editedText = ({ heldBefore, typed }: HouseholdFormEdits, field: Exclude<keyof HouseholdFormValues, "language">) =>
  sameOnceSaved(typed[field], heldBefore[field]) ? undefined : typed[field];

const memberChanges = (id: MemberId, name: string | undefined, email: string | undefined) =>
  name === undefined && email === undefined
    ? []
    : [
        {
          id,
          ...(name === undefined ? {} : { name }),
          ...(email === undefined ? {} : { email: isBlank(email) ? null : email }),
        },
      ];

export const changesFrom = (
  edits: HouseholdFormEdits,
  { you, partner }: YouAndPartner,
): Result<HouseholdChanges, HouseholdFormProblem> => {
  const changes = HouseholdChanges.safeParse({
    members: [
      ...memberChanges(you.id, editedText(edits, "yourName"), editedText(edits, "yourEmail")),
      ...memberChanges(partner.id, editedText(edits, "partnerName"), editedText(edits, "partnerEmail")),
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
