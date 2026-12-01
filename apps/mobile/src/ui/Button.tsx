import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text } from "react-native";
import { buttonColoursOf, type ButtonVariant } from "./colourRoles";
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

export const Button = (
  props: ButtonContent & {
    readonly variant?: ButtonVariant;
    readonly disabled?: boolean;
    readonly onPress: () => void;
  },
) => {
  const { background, text } = buttonColoursOf(useTheme(), props.variant ?? "primary");
  const { t } = useTranslation();
  const disabled = props.disabled ?? false;
  const spokenName =
    props.label === undefined
      ? props.accessibilityLabel
      : props.context
        ? t("common.labelWithContext", { label: props.label, context: props.context })
        : props.label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenName}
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
