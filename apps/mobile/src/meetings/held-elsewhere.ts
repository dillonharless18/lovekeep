import type { MeetingHeldOn, OtherPhoneError } from "@kin/shared";

export type HeldElsewhere = Exclude<MeetingHeldOn, { readonly kind: "this-phone" }>;

export const heldElsewhereIn = ({ heldOn }: { readonly heldOn?: MeetingHeldOn | undefined }): HeldElsewhere | undefined =>
  heldOn?.kind === "this-phone" ? undefined : heldOn;

export const heldElsewhereAfter = (error: OtherPhoneError, partnerName: string): HeldElsewhere =>
  error === "on-partners-phone" ? { kind: "partners-phone", name: partnerName } : { kind: "your-other-phone" };

export type HeldElsewhereLine = {
  readonly key: "meetings.onPartnersPhone" | "meetings.onYourOtherPhone";
  readonly values?: { readonly name: string };
};

export const heldElsewhereLine = (held: HeldElsewhere): HeldElsewhereLine =>
  held.kind === "partners-phone"
    ? { key: "meetings.onPartnersPhone", values: { name: held.name } }
    : { key: "meetings.onYourOtherPhone" };
