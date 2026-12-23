import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { buttonColoursOf, type ButtonVariant } from "./colourRoles";
import { pressableOpacityOf } from "./core";
import { Tappable } from "./Tappable";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, radii, spacing, typeScale } from "./tokens";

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

const spokenNameOf = (content: ButtonContent, t: TFunction): string => {
  if (content.label === undefined) return content.accessibilityLabel;
  return content.context ? t("common.labelWithContext", { label: content.label, context: content.context }) : content.label;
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
  return (
    <Tappable
      accessibilityRole="button"
      accessibilityLabel={spokenNameOf(props, t)}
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
        opacity: pressableOpacityOf({ disabled, pressed }),
      })}
    >
      {props.icon ?? <Text style={[typeScale.bodyStrong, { color: text }]}>{props.label}</Text>}
    </Tappable>
  );
};
