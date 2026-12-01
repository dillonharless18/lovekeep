import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import { buttonColoursOf, type ButtonVariant } from "./core";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, opacities, radii, spacing, typeScale } from "./tokens";

type ButtonContent =
  | {
      readonly label: string;
      readonly context?: string;
      readonly icon?: undefined;
      readonly accessibilityLabel?: undefined;
    }
  | {
      readonly icon: ReactNode;
      readonly accessibilityLabel: string;
      readonly label?: undefined;
      readonly context?: undefined;
    };

const spokenNameOf = ({ label, context, accessibilityLabel }: ButtonContent) =>
  label === undefined ? accessibilityLabel : [label, context].filter(Boolean).join(" ");

export const Button = (
  props: ButtonContent & {
    readonly variant?: ButtonVariant;
    readonly disabled?: boolean;
    readonly onPress: () => void;
  },
) => {
  const { background, text } = buttonColoursOf(useTheme(), props.variant ?? "primary");
  const disabled = props.disabled ?? false;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenNameOf(props)}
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
