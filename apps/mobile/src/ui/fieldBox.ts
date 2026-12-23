import type { ViewStyle } from "react-native";
import { fieldBorderOf } from "./colourRoles";
import { MIN_TOUCH_TARGET, borderWidths, radii, spacing, type Theme } from "./tokens";

export const fieldBoxOf = (theme: Theme, hasError: boolean): ViewStyle => ({
  minHeight: MIN_TOUCH_TARGET,
  backgroundColor: theme.colours.surface,
  borderWidth: borderWidths.thin,
  borderColor: fieldBorderOf(theme, hasError),
  borderRadius: radii.field,
  paddingHorizontal: spacing.lg,
  paddingVertical: spacing.md,
});
