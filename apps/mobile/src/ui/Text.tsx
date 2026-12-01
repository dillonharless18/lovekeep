import type { ReactNode } from "react";
import { Text as NativeText, type AccessibilityRole } from "react-native";
import { useTheme } from "./ThemeProvider";
import { typeScale } from "./tokens";

type TextTone = "ink" | "muted" | "danger";

export const Text = (props: {
  readonly children: ReactNode;
  readonly variant?: "body" | "bodyStrong" | "label" | "small" | "caption";
  readonly tone?: TextTone;
  readonly accessibilityRole?: AccessibilityRole;
  readonly testID?: string;
}) => {
  const { colours } = useTheme();
  return (
    <NativeText
      testID={props.testID}
      accessibilityRole={props.accessibilityRole}
      style={[typeScale[props.variant ?? "body"], { color: colours[props.tone ?? "ink"] }]}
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
