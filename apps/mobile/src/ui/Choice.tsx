import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { choiceColoursOf } from "./colourRoles";
import { Tappable } from "./Tappable";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, spacing, typeScale } from "./tokens";

export const Choice = (props: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) => {
  const { background, text, border } = choiceColoursOf(useTheme(), props.selected);
  return (
    <Tappable
      accessibilityRole="radio"
      accessibilityState={{ selected: props.selected }}
      accessibilityLabel={props.label}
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
      }}
    >
      <Text style={[typeScale.label, { color: text }]}>{props.label}</Text>
    </Tappable>
  );
};

export const Choices = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>{children}</View>
);
