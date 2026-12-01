import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, spacing, typeScale } from "./tokens";

export const Choice = (props: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) => {
  const { colours } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: props.selected }}
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={{
        minHeight: MIN_TOUCH_TARGET,
        justifyContent: "center",
        borderRadius: radii.pill,
        borderWidth: borderWidths.thin,
        borderColor: props.selected ? colours.primary : colours.outline,
        paddingHorizontal: spacing.lg,
        backgroundColor: props.selected ? colours.primary : colours.fill,
      }}
    >
      <Text style={[typeScale.label, { color: props.selected ? colours.onPrimary : colours.ink }]}>
        {props.label}
      </Text>
    </Pressable>
  );
};

export const Choices = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>{children}</View>
);
