import type { HouseholdView, MemberId } from "@kin/shared";
import { MEMBER_COLOURS, themes, type ColourToken, type MemberColour, type MemberPalette, type Theme } from "./tokens";

export const memberColourOf = (household: HouseholdView, memberId: MemberId): MemberColour | undefined => {
  const position = household.members.findIndex(({ id }) => id === memberId);
  return position === -1 ? undefined : MEMBER_COLOURS[position % MEMBER_COLOURS.length];
};

export const initialOf = (name: string): string => (Array.from(name.trim())[0] ?? "").toLocaleUpperCase();

export type SystemAppearance = "light" | "dark" | "unspecified" | null | undefined;

export const themeFor = (appearance: SystemAppearance): Theme =>
  appearance === "dark" ? themes.dark : themes.light;

export type ColourPair = { readonly background: string; readonly text: string };

const neutralColoursOf = ({ colours }: Theme): ColourPair => ({ background: colours.fill, text: colours.ink });

export type ButtonVariant = "primary" | "secondary" | "destructive";

export const buttonColoursOf = (theme: Theme, variant: ButtonVariant): ColourPair => {
  switch (variant) {
    case "primary":
      return { background: theme.colours.primary, text: theme.colours.onPrimary };
    case "secondary":
      return neutralColoursOf(theme);
    case "destructive":
      return { background: theme.colours.destructive, text: theme.colours.onDestructive };
  }
};

export const avatarColoursOf = (theme: Theme, colour: MemberColour | undefined): ColourPair =>
  colour ? { background: theme.member[colour].solid, text: theme.member[colour].onSolid } : neutralColoursOf(theme);

export type ChipTone = "neutral" | "highlight" | MemberColour;

export const chipColoursOf = (theme: Theme, tone: ChipTone): ColourPair => {
  switch (tone) {
    case "neutral":
      return neutralColoursOf(theme);
    case "highlight":
      return { background: theme.colours.highlight, text: theme.colours.onHighlight };
    default:
      return { background: theme.member[tone].tint, text: theme.member[tone].onTint };
  }
};

export type NoticeTone = "info" | "highlight" | "error";

export const noticeColoursOf = (theme: Theme, tone: NoticeTone): ColourPair => {
  switch (tone) {
    case "info":
      return neutralColoursOf(theme);
    case "highlight":
      return { background: theme.colours.highlight, text: theme.colours.ink };
    case "error":
      return { background: theme.colours.dangerTint, text: theme.colours.danger };
  }
};

export const noticeIsAlert = (tone: NoticeTone): boolean => tone === "error";

export type BorderedColours = ColourPair & { readonly border: string };

const selectedColoursOf = ({ colours }: Theme): BorderedColours => ({
  background: colours.primary,
  text: colours.onPrimary,
  border: colours.primary,
});

export const choiceColoursOf = (theme: Theme, selected: boolean): BorderedColours =>
  selected ? selectedColoursOf(theme) : { ...neutralColoursOf(theme), border: theme.colours.outline };

export const checkboxColoursOf = (theme: Theme, checked: boolean): BorderedColours =>
  checked
    ? selectedColoursOf(theme)
    : { background: theme.colours.surface, text: theme.colours.ink, border: theme.colours.outline };

export const fieldBorderOf = ({ colours }: Theme, hasError: boolean): string =>
  hasError ? colours.danger : colours.outline;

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

const SURFACES: readonly ColourToken[] = ["ground", "surface", "fill", "highlight", "dangerTint"];
const TEXT_ON_SURFACES: readonly ThemeToken[] = ["ink", "muted", "danger"];
const CONTROLS_ON_SURFACES: readonly ThemeToken[] = [
  "outline",
  "primary",
  "destructive",
  ...MEMBER_COLOURS.map((colour) => `${colour}.solid` as const),
];

const onEverySurface = (foregrounds: readonly ThemeToken[], minimum: number) =>
  foregrounds.flatMap((foreground) => SURFACES.map((background) => ({ foreground, background, minimum })));

const textOn = (foreground: ThemeToken, background: ThemeToken) => ({ foreground, background, minimum: TEXT });

export const CONTRAST_PAIRS: readonly ContrastPair<ThemeToken>[] = [
  ...onEverySurface(TEXT_ON_SURFACES, TEXT),
  ...onEverySurface(CONTROLS_ON_SURFACES, NON_TEXT),
  textOn("onPrimary", "primary"),
  textOn("onDestructive", "destructive"),
  textOn("onHighlight", "highlight"),
  textOn("onHighlight", "surface"),
  ...MEMBER_COLOURS.flatMap((colour) => [
    textOn(`${colour}.onSolid`, `${colour}.solid`),
    textOn(`${colour}.onTint`, `${colour}.tint`),
    textOn("ink", `${colour}.tint`),
    textOn("muted", `${colour}.tint`),
  ]),
];
