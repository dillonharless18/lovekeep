import type { HouseholdView, MemberId } from "@kin/shared";
import { MEMBER_COLOURS, themes, type ColourToken, type MemberColour, type MemberPalette, type Theme } from "./tokens";

export const memberColourOf = (household: HouseholdView, memberId: MemberId): MemberColour | undefined => {
  const position = household.members.findIndex(({ id }) => id === memberId);
  return position === -1 ? undefined : MEMBER_COLOURS[position % MEMBER_COLOURS.length];
};

export const themeFor = (appearance: string | null | undefined): Theme =>
  appearance === "dark" ? themes.dark : themes.light;

type MemberToken = `${MemberColour}.${keyof MemberPalette}`;
export type ThemeToken = ColourToken | MemberToken;

export const flatColoursOf = (theme: Theme): Readonly<Record<ThemeToken, string>> => {
  const memberColours = MEMBER_COLOURS.flatMap((colour) =>
    Object.entries(theme.member[colour]).map(([part, value]) => [`${colour}.${part}`, value] as const),
  );
  return { ...theme.colours, ...Object.fromEntries(memberColours) } as Record<ThemeToken, string>;
};

export type ContrastPair<Token extends string> = {
  readonly foreground: Token;
  readonly background: Token;
  readonly minimum: number;
};

export type ContrastShortfall<Token extends string> = ContrastPair<Token> & { readonly ratio: number };

const channelLuminance = (channel: number) => {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};

const channelAt = (hex: string, start: number) => channelLuminance(parseInt(hex.slice(start, start + 2), 16));

const relativeLuminance = (hex: string) =>
  0.2126 * channelAt(hex, 1) + 0.7152 * channelAt(hex, 3) + 0.0722 * channelAt(hex, 5);

// WCAG 2.1 contrast ratio: https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio
export const contrastRatio = (foreground: string, background: string): number => {
  const [first, second] = [relativeLuminance(foreground), relativeLuminance(background)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

export const contrastShortfalls = <Token extends string>(
  colours: Readonly<Record<Token, string>>,
  pairs: readonly ContrastPair<Token>[],
): readonly ContrastShortfall<Token>[] =>
  pairs
    .map((pair) => ({ ...pair, ratio: contrastRatio(colours[pair.foreground], colours[pair.background]) }))
    .filter(({ ratio, minimum }) => ratio < minimum);

// WCAG 2.1 AA: 4.5:1 for text (1.4.3), 3:1 for control boundaries and graphics (1.4.11).
const TEXT = 4.5;
const NON_TEXT = 3;

const textOn = (foreground: ThemeToken, backgrounds: readonly ThemeToken[]) =>
  backgrounds.map((background) => ({ foreground, background, minimum: TEXT }));

const memberPairs = (colour: MemberColour): readonly ContrastPair<ThemeToken>[] => [
  { foreground: `${colour}.onSolid`, background: `${colour}.solid`, minimum: TEXT },
  { foreground: `${colour}.onTint`, background: `${colour}.tint`, minimum: TEXT },
  { foreground: `${colour}.solid`, background: "surface", minimum: NON_TEXT },
  { foreground: `${colour}.solid`, background: "ground", minimum: NON_TEXT },
];

export const CONTRAST_PAIRS: readonly ContrastPair<ThemeToken>[] = [
  ...textOn("ink", ["ground", "surface", "fill", "highlight", "dangerTint"]),
  ...textOn("muted", ["ground", "surface", "fill"]),
  ...textOn("onHighlight", ["highlight", "surface"]),
  ...textOn("onPrimary", ["primary"]),
  ...textOn("onDestructive", ["destructive"]),
  ...textOn("danger", ["ground", "surface", "dangerTint"]),
  { foreground: "outline", background: "surface", minimum: NON_TEXT },
  { foreground: "outline", background: "ground", minimum: NON_TEXT },
  { foreground: "primary", background: "ground", minimum: NON_TEXT },
  ...MEMBER_COLOURS.flatMap(memberPairs),
];
