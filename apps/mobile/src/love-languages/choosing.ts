import { LoveLanguage, maySetLoveLanguagesOf, type HouseholdView, type LoveLanguages, type MemberView } from "@lovekeep/shared";
import type { LoveLanguagesProblem } from "../session/core";

export const withFirst = (chosen: LoveLanguages, picked: LoveLanguage): LoveLanguages => {
  const [first, second] = chosen;
  if (picked === second) return first ? [picked, first] : [picked];
  return second ? [picked, second] : [picked];
};

export const withSecond = ([first]: LoveLanguages, picked: LoveLanguage | undefined): LoveLanguages => {
  if (!first) return [];
  return picked && picked !== first ? [first, picked] : [first];
};

export const secondsToPickFrom = ([first]: LoveLanguages): readonly LoveLanguage[] =>
  first ? LoveLanguage.options.filter((loveLanguage) => loveLanguage !== first) : [];

export const whatOpensFor = (member: MemberView): "choosing" | "meanings" =>
  maySetLoveLanguagesOf(member) ? "choosing" : "meanings";

export const memberToChooseFor = ({ members }: HouseholdView, asked: unknown): MemberView => {
  const member = members.find(({ id }) => id === asked) ?? members.find(({ you }) => you);
  if (!member) throw new Error("Exactly one Member must be you");
  return member;
};

export type WhyNotSaved =
  | "common.unreachable"
  | "loveLanguages.notSaved.tooManyChanges"
  | "loveLanguages.notSaved.memberGone"
  | "loveLanguages.notSaved.theirsNow"
  | "loveLanguages.notSaved.householdChanged";

export const whyNotSaved = (problem: LoveLanguagesProblem, memberNow: MemberView): WhyNotSaved => {
  switch (problem) {
    case "unreachable":
      return "common.unreachable";
    case "rate-limited":
      return "loveLanguages.notSaved.tooManyChanges";
    case "member-not-in-household":
      return "loveLanguages.notSaved.memberGone";
    case "love-languages-owned-by-member":
    case "household-changed":
      return maySetLoveLanguagesOf(memberNow) ? "loveLanguages.notSaved.householdChanged" : "loveLanguages.notSaved.theirsNow";
  }
};
