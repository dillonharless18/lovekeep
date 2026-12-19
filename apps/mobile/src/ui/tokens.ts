export const COLOUR_TOKENS = [
  "ground",
  "surface",
  "fill",
  "ink",
  "muted",
  "outline",
  "divider",
  "highlight",
  "onHighlight",
  "primary",
  "onPrimary",
  "destructive",
  "onDestructive",
  "danger",
  "dangerTint",
] as const;
export type ColourToken = (typeof COLOUR_TOKENS)[number];

export const MEMBER_COLOURS = ["coral", "teal"] as const;
export type MemberColour = (typeof MEMBER_COLOURS)[number];

export type MemberPalette = {
  readonly solid: string;
  readonly onSolid: string;
  readonly tint: string;
  readonly onTint: string;
};

export type ThemeScheme = "light" | "dark";

export type Theme = {
  readonly scheme: ThemeScheme;
  readonly colours: Readonly<Record<ColourToken, string>>;
  readonly member: Readonly<Record<MemberColour, MemberPalette>>;
};

export const themes: Readonly<Record<ThemeScheme, Theme>> = {
  light: {
    scheme: "light",
    colours: {
      ground: "#F1F5EF",
      surface: "#FFFFFF",
      fill: "#E7EFE4",
      ink: "#1E2B24",
      muted: "#3F4D45",
      outline: "#6B7A70",
      divider: "#C3CFBE",
      highlight: "#F2EEDB",
      onHighlight: "#6A5513",
      primary: "#1E2B24",
      onPrimary: "#FFFFFF",
      destructive: "#B3261E",
      onDestructive: "#FFFFFF",
      danger: "#B3261E",
      dangerTint: "#FBE4E2",
    },
    member: {
      coral: { solid: "#C3543A", onSolid: "#FFFFFF", tint: "#FBE7E2", onTint: "#9A3B25" },
      teal: { solid: "#1F7A6E", onSolid: "#FFFFFF", tint: "#DDF0EC", onTint: "#17594F" },
    },
  },
  dark: {
    scheme: "dark",
    colours: {
      ground: "#1E2B24",
      surface: "#2A3830",
      fill: "#33413A",
      ink: "#F1F5EF",
      muted: "#BFCCC4",
      outline: "#8A9A90",
      divider: "#4A5A50",
      highlight: "#3B3621",
      onHighlight: "#F2EEDB",
      primary: "#F1F5EF",
      onPrimary: "#1E2B24",
      destructive: "#F2B8B5",
      onDestructive: "#601410",
      danger: "#F2B8B5",
      dangerTint: "#4A2422",
    },
    member: {
      coral: { solid: "#E98A73", onSolid: "#1E2B24", tint: "#4A2C24", onTint: "#F6C3B6" },
      teal: { solid: "#6FC2B6", onSolid: "#1E2B24", tint: "#1F3F3A", onTint: "#A9E0D7" },
    },
  },
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radii = { box: 8, field: 16, tile: 22, card: 28, pill: 999 } as const;

export const borderWidths = { thin: 1, thick: 2 } as const;

export const opacities = { pressed: 0.85, disabled: 0.5 } as const;

export const MIN_TOUCH_TARGET = 44;

export const sizes = {
  checkbox: 24,
  tileMinHeight: 96,
  tilePadding: 18,
  providerButton: 48,
  icon: 22,
  iconStroke: 2,
  avatar: { small: 32, large: 44 },
  avatarInitialRatio: 0.42,
  levelMeter: { height: 72, barWidth: 8, barMinHeight: 8, gap: 6 },
} as const;
export type AvatarSize = keyof typeof sizes.avatar;

export const fonts = {
  headingSemiBold: "BricolageGrotesque_600SemiBold",
  headingBold: "BricolageGrotesque_700Bold",
  body: "DMSans_400Regular",
  bodyMedium: "DMSans_500Medium",
  bodySemiBold: "DMSans_600SemiBold",
} as const;

export const typeScale = {
  display: { fontFamily: fonts.headingBold, fontSize: 60, lineHeight: 68 },
  title: { fontFamily: fonts.headingBold, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.headingBold, fontSize: 18, lineHeight: 24 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.bodySemiBold, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: fonts.bodySemiBold, fontSize: 15, lineHeight: 20 },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: fonts.bodySemiBold, fontSize: 13, lineHeight: 18 },
} as const;
export type TypeVariant = keyof typeof typeScale;
