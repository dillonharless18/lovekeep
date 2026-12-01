import type { ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "./ThemeProvider";
import { radii, spacing, typeScale, type MemberColour, type Theme } from "./tokens";

export const Screen = ({ children }: { readonly children: ReactNode }) => {
  const { colours } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.ground }}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.xxl, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
};

type CardTone = "surface" | "fill" | "highlight";

export const Card = (props: { readonly children: ReactNode; readonly tone?: CardTone }) => {
  const { colours } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colours[props.tone ?? "surface"],
        borderRadius: radii.card,
        padding: spacing.xl,
        gap: spacing.md,
      }}
    >
      {props.children}
    </View>
  );
};

type ChipTone = "neutral" | "highlight" | MemberColour;

const chipColoursFor = ({ colours, member }: Theme, tone: ChipTone) => {
  switch (tone) {
    case "neutral":
      return { background: colours.fill, text: colours.ink };
    case "highlight":
      return { background: colours.highlight, text: colours.onHighlight };
    default:
      return { background: member[tone].tint, text: member[tone].onTint };
  }
};

export const Chip = (props: { readonly label: string; readonly tone?: ChipTone }) => {
  const { background, text } = chipColoursFor(useTheme(), props.tone ?? "neutral");
  return (
    <View
      style={{
        alignSelf: "flex-start",
        backgroundColor: background,
        borderRadius: radii.pill,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <Text style={[typeScale.caption, { color: text }]}>{props.label}</Text>
    </View>
  );
};

type NoticeTone = "info" | "highlight" | "error";

const noticeColoursFor = ({ colours }: Theme, tone: NoticeTone) => {
  switch (tone) {
    case "info":
      return { background: colours.fill, text: colours.ink };
    case "highlight":
      return { background: colours.highlight, text: colours.ink };
    case "error":
      return { background: colours.dangerTint, text: colours.danger };
  }
};

export const Notice = (props: { readonly message: string; readonly tone?: NoticeTone }) => {
  const tone = props.tone ?? "info";
  const { background, text } = noticeColoursFor(useTheme(), tone);
  return (
    <View style={{ backgroundColor: background, borderRadius: radii.tile, padding: spacing.lg }}>
      <Text accessibilityRole={tone === "error" ? "alert" : undefined} style={[typeScale.body, { color: text }]}>
        {props.message}
      </Text>
    </View>
  );
};
