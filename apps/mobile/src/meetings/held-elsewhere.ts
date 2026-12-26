import type { MeetingHeldOn, OtherPhoneError } from "@lovekeep/shared";
import type { Translate } from "../i18n";

export type HeldElsewhere = Exclude<MeetingHeldOn, { readonly kind: "this-phone" }>;

export const heldElsewhereIn = ({ heldOn }: { readonly heldOn?: MeetingHeldOn | undefined }): HeldElsewhere | undefined =>
  heldOn?.kind === "this-phone" ? undefined : heldOn;

export const isOnAnotherPhone = (kind: string | undefined): kind is OtherPhoneError =>
  kind === "on-partners-phone" || kind === "on-your-other-phone";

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

export const heldElsewhereText = (t: Translate, held: HeldElsewhere): string => {
  const { key, values } = heldElsewhereLine(held);
  return t(key, values);
};
