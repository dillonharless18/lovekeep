import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { choiceColoursOf } from "./colourRoles";
import { pressableOpacityOf } from "./core";
import { Tappable } from "./Tappable";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, spacing, typeScale } from "./tokens";

export const Choice = (props: {
  readonly label: string;
  readonly context?: string | undefined;
  readonly selected: boolean;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
}) => {
  const { background, text, border } = choiceColoursOf(useTheme(), props.selected);
  const { t } = useTranslation();
  const { label, context } = props;
  const disabled = props.disabled ?? false;
  return (
    <Tappable
      accessibilityRole="radio"
      accessibilityState={{ selected: props.selected, disabled }}
      accessibilityLabel={context ? t("common.labelWithContext", { label, context }) : label}
      disabled={disabled}
      onPress={props.onPress}
      style={{
        minHeight: MIN_TOUCH_TARGET,
        minWidth: MIN_TOUCH_TARGET,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.pill,
        borderWidth: borderWidths.thin,
        borderColor: border,
        paddingHorizontal: spacing.lg,
        backgroundColor: background,
        opacity: pressableOpacityOf({ disabled }),
      }}
    >
      <Text style={[typeScale.label, { color: text }]}>{label}</Text>
    </Tappable>
  );
};

export const Choices = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>{children}</View>
);
