import {
  instantOf,
  localDateOf,
  type HouseholdView,
  type LocalDate,
  type LocalTime,
  type MemberId,
  type TimeZone,
} from "@lovekeep/shared";
import { MEMBER_COLOURS, opacities, spacing, themes, type ColourToken, type MemberColour, type MemberPalette, type Theme } from "./tokens";

export const memberColourOf = (household: HouseholdView, memberId: MemberId): MemberColour | undefined => {
  const position = household.members.findIndex(({ id }) => id === memberId);
  return position === -1 ? undefined : MEMBER_COLOURS[position % MEMBER_COLOURS.length];
};

export type MeterBars = readonly number[];

export const initialOf = (name: string): string => (Array.from(name.trim())[0] ?? "").toLocaleUpperCase();

export type SystemAppearance = "light" | "dark" | "unspecified" | null | undefined;

export const themeFor = (appearance: SystemAppearance): Theme =>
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

const WCAG_AA_TEXT_CONTRAST = 4.5;
const WCAG_AA_NON_TEXT_CONTRAST = 3;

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

const textOn = (foreground: ThemeToken, background: ThemeToken) => ({ foreground, background, minimum: WCAG_AA_TEXT_CONTRAST });

export const CONTRAST_PAIRS: readonly ContrastPair<ThemeToken>[] = [
  ...onEverySurface(TEXT_ON_SURFACES, WCAG_AA_TEXT_CONTRAST),
  ...onEverySurface(CONTROLS_ON_SURFACES, WCAG_AA_NON_TEXT_CONTRAST),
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

export const pressableOpacityOf = (state: { readonly disabled?: boolean; readonly pressed?: boolean }): number => {
  if (state.disabled) return opacities.disabled;
  return state.pressed ? opacities.pressed : 1;
};

const GAP_ABOVE_KEYBOARD = spacing.lg;

export const scrollThatClearsKeyboard = (at: {
  readonly fieldBottom: number;
  readonly keyboard: { readonly screenY: number; readonly height: number };
  readonly scrolledTo: number;
}): number | undefined => {
  if (at.keyboard.height === 0) return undefined;
  const shortfall = at.fieldBottom + GAP_ABOVE_KEYBOARD - at.keyboard.screenY;
  return shortfall > 0 ? at.scrolledTo + shortfall : undefined;
};

export const TIME_PICKER_ZONE = "UTC";

export const timeToPicker = (time: LocalTime): Date => new Date(`2026-01-01T${time}:00.000Z`);

export const timePicked = (picked: Date): LocalTime => picked.toISOString().slice(11, 16);

export const dayToPicker = (day: LocalDate, timeZone: TimeZone): Date => instantOf(day, "12:00", timeZone);

export const dayPicked = (picked: Date, timeZone: TimeZone): LocalDate => localDateOf(picked, timeZone);
