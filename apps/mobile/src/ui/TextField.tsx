import { Text, TextInput, View, type TextInputProps } from "react-native";
import { fieldBorderOf } from "./colourRoles";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, spacing, typeScale } from "./tokens";

export const TextField = (
  props: Omit<
    TextInputProps,
    "style" | "accessibilityLabel" | "accessibilityLabelledBy" | "aria-label" | "aria-labelledby"
  > & {
    readonly label: string;
    readonly error?: string;
  },
) => {
  const theme = useTheme();
  const { colours } = theme;
  const { label, error, ...input } = props;
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[typeScale.label, { color: colours.ink }]}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        placeholderTextColor={colours.muted}
        style={[
          typeScale.body,
          {
            minHeight: MIN_TOUCH_TARGET,
            color: colours.ink,
            backgroundColor: colours.surface,
            borderWidth: borderWidths.thin,
            borderColor: fieldBorderOf(theme, Boolean(error)),
            borderRadius: radii.field,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
          },
        ]}
      />
      {error && (
        <Text accessibilityRole="alert" style={[typeScale.small, { color: colours.danger }]}>
          {error}
        </Text>
      )}
    </View>
  );
};
