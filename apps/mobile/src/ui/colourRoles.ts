import type { Theme, MemberColour, MemberPalette } from "./tokens";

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

const paletteOf = (theme: Theme, colour: MemberColour | undefined): MemberPalette | undefined =>
  colour ? theme.member[colour] : undefined;

export const avatarColoursOf = (theme: Theme, colour: MemberColour | undefined): ColourPair => {
  const palette = paletteOf(theme, colour);
  return palette ? { background: palette.solid, text: palette.onSolid } : neutralColoursOf(theme);
};

export const meterColourOf = (theme: Theme, colour: MemberColour | undefined): string =>
  paletteOf(theme, colour)?.solid ?? theme.colours.muted;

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

export type SwitchColours = { readonly off: string; readonly on: string; readonly thumb: string };

export const switchColoursOf = ({ colours }: Theme): SwitchColours => ({
  off: colours.outline,
  on: colours.primary,
  thumb: colours.surface,
});
