import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { checkboxColoursOf } from "./colourRoles";
import { pressableOpacityOf } from "./core";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, sizes, spacing, typeScale } from "./tokens";

const TICK_LINE_HEIGHT = sizes.checkbox - 2 * borderWidths.thick;

export const Checkbox = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => {
  const theme = useTheme();
  const box = checkboxColoursOf(theme, props.checked);
  const boxSize = sizes.checkbox * useWindowDimensions().fontScale;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: props.checked, disabled: props.disabled }}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{
        minHeight: MIN_TOUCH_TARGET,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        opacity: pressableOpacityOf({ disabled: props.disabled }),
      }}
    >
      <View
        style={{
          width: boxSize,
          height: boxSize,
          borderWidth: borderWidths.thick,
          borderColor: box.border,
          borderRadius: radii.box,
          backgroundColor: box.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.checked && (
          <Text style={[typeScale.bodyStrong, { lineHeight: TICK_LINE_HEIGHT, color: box.text }]}>✓</Text>
        )}
      </View>
      <Text style={[typeScale.body, { flex: 1, color: theme.colours.ink }]}>{props.label}</Text>
    </Pressable>
  );
};
