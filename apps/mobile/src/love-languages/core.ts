import type { HouseholdView, LoveLanguage, LoveLanguages, MemberId } from "@lovekeep/shared";
import type { Translate } from "../i18n";

export const loveLanguagesLine = (chosen: LoveLanguages, t: Translate): string => {
  const [first, second] = chosen.map((loveLanguage) => t(`loveLanguages.names.${loveLanguage}`));
  if (!first) return t("loveLanguages.notSet");
  return second ? t("loveLanguages.firstThenSecond", { first, second }) : first;
};

export type MembersChoice = {
  readonly memberId: MemberId;
  readonly name: string;
  readonly you: boolean;
  readonly place: "first" | "second";
};

export const chosenBy = ({ members }: HouseholdView, loveLanguage: LoveLanguage): readonly MembersChoice[] =>
  members
    .filter(({ loveLanguages }) => loveLanguages.includes(loveLanguage))
    .map(({ id, name, you, loveLanguages }) => ({
      memberId: id,
      name,
      you,
      place: loveLanguages[0] === loveLanguage ? "first" : "second",
    }));

export const whoseChoice = ({ name, you, place }: MembersChoice, t: Translate): string =>
  you ? t(`loveLanguages.yours.${place}`) : t(`loveLanguages.partners.${place}`, { name });
