import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, opacities, radii, spacing, typeScale } from "./tokens";

const BOX_SIZE = 24;
const TICK_LINE_HEIGHT = BOX_SIZE - 2 * borderWidths.thick;

export const Checkbox = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => {
  const { colours } = useTheme();
  const boxSize = BOX_SIZE * useWindowDimensions().fontScale;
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
        opacity: props.disabled ? opacities.disabled : 1,
      }}
    >
      <View
        style={{
          width: boxSize,
          height: boxSize,
          borderWidth: borderWidths.thick,
          borderColor: props.checked ? colours.primary : colours.outline,
          borderRadius: radii.box,
          backgroundColor: props.checked ? colours.primary : colours.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.checked && (
          <Text style={[typeScale.bodyStrong, { lineHeight: TICK_LINE_HEIGHT, color: colours.onPrimary }]}>✓</Text>
        )}
      </View>
      <Text style={[typeScale.body, { flex: 1, color: colours.ink }]}>{props.label}</Text>
    </Pressable>
  );
};
