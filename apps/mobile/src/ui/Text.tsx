import type { ReactNode } from "react";
import { Text as NativeText, type AccessibilityRole } from "react-native";
import { useTheme } from "./ThemeProvider";
import { typeScale } from "./tokens";

type TextTone = "ink" | "muted" | "danger";

export const Text = (props: {
  readonly children: ReactNode;
  readonly variant?: "display" | "title" | "body" | "bodyStrong" | "label" | "small" | "caption";
  readonly tone?: TextTone;
  readonly accessibilityRole?: AccessibilityRole;
  readonly accessibilityLabel?: string;
  readonly tabularNumbers?: boolean;
}) => {
  const { colours } = useTheme();
  return (
    <NativeText
      accessibilityRole={props.accessibilityRole}
      accessibilityLabel={props.accessibilityLabel}
      style={[
        typeScale[props.variant ?? "body"],
        { color: colours[props.tone ?? "ink"] },
        props.tabularNumbers && { fontVariant: ["tabular-nums"] },
      ]}
    >
      {props.children}
    </NativeText>
  );
};

export const Heading = (props: { readonly children: ReactNode; readonly level?: "display" | "title" | "heading" }) => {
  const { colours } = useTheme();
  return (
    <NativeText accessibilityRole="header" style={[typeScale[props.level ?? "title"], { color: colours.ink }]}>
      {props.children}
    </NativeText>
  );
};
