import {
  LoveLanguage,
  maySetLoveLanguagesOf,
  type HouseholdView,
  type LoveLanguages,
  type MemberId,
  type MemberView,
} from "@lovekeep/shared";
import { youAndPartner } from "../household/core";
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

export const memberToChooseFor = (household: HouseholdView, asked: unknown): MemberView =>
  household.members.find(({ id }) => id === asked) ?? youAndPartner(household).you;

export type UnsavedPicks = {
  readonly memberId: MemberId;
  readonly over: LoveLanguages;
  readonly picked: LoveLanguages;
};

const sameChoice = (one: LoveLanguages, other: LoveLanguages) =>
  one.length === other.length && one.every((loveLanguage, place) => loveLanguage === other[place]);

export const picksStillStanding = (memberNow: MemberView, unsaved: UnsavedPicks | undefined): UnsavedPicks | undefined =>
  unsaved?.memberId === memberNow.id &&
  maySetLoveLanguagesOf(memberNow) &&
  sameChoice(unsaved.over, memberNow.loveLanguages)
    ? unsaved
    : undefined;

export const chosenNow = (memberNow: MemberView, unsaved: UnsavedPicks | undefined): LoveLanguages =>
  picksStillStanding(memberNow, unsaved)?.picked ?? memberNow.loveLanguages;

export const problemOncePicksDrop = (problem: LoveLanguagesProblem | undefined): LoveLanguagesProblem | undefined =>
  problem === "unreachable" || problem === "rate-limited" ? undefined : problem;

export type WhyNotSaved =
  | "common.unreachable"
  | "loveLanguages.notSaved.tooManyChanges"
  | "loveLanguages.notSaved.memberGone"
  | "loveLanguages.notSaved.theirsNow"
  | "loveLanguages.notSaved.householdChanged";

export const whyNotSaved = (problem: LoveLanguagesProblem, memberNow: MemberView): WhyNotSaved | undefined => {
  const maySetNow = maySetLoveLanguagesOf(memberNow);
  switch (problem) {
    case "unreachable":
      return maySetNow ? "common.unreachable" : undefined;
    case "rate-limited":
      return maySetNow ? "loveLanguages.notSaved.tooManyChanges" : undefined;
    case "member-not-in-household":
      return "loveLanguages.notSaved.memberGone";
    case "love-languages-owned-by-member":
    case "household-changed":
      return maySetNow ? "loveLanguages.notSaved.householdChanged" : "loveLanguages.notSaved.theirsNow";
  }
};
