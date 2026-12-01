import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, opacities, radii, spacing, typeScale, type Theme } from "./tokens";

type ButtonVariant = "primary" | "secondary" | "destructive";

type ButtonContent =
  | { readonly label: string; readonly icon?: undefined; readonly accessibilityLabel?: undefined }
  | { readonly icon: ReactNode; readonly accessibilityLabel: string; readonly label?: undefined };

const coloursFor = ({ colours }: Theme, variant: ButtonVariant) => {
  switch (variant) {
    case "primary":
      return { background: colours.primary, text: colours.onPrimary };
    case "secondary":
      return { background: colours.fill, text: colours.ink };
    case "destructive":
      return { background: colours.destructive, text: colours.onDestructive };
  }
};

export const Button = (
  props: ButtonContent & {
    readonly variant?: ButtonVariant;
    readonly disabled?: boolean;
    readonly onPress: () => void;
  },
) => {
  const { background, text } = coloursFor(useTheme(), props.variant ?? "primary");
  const disabled = props.disabled ?? false;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed }) => ({
        minHeight: MIN_TOUCH_TARGET,
        minWidth: MIN_TOUCH_TARGET,
        borderRadius: radii.pill,
        backgroundColor: background,
        paddingHorizontal: props.icon ? spacing.sm : spacing.xl,
        paddingVertical: spacing.md,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? opacities.disabled : pressed ? opacities.pressed : 1,
      })}
    >
      {props.icon ?? <Text style={[typeScale.bodyStrong, { color: text }]}>{props.label}</Text>}
    </Pressable>
  );
};
