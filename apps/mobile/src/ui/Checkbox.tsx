import { Pressable, Text, View } from "react-native";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, opacities, radii, spacing, typeScale } from "./tokens";

const BOX_SIZE = 24;

export const Checkbox = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => {
  const { colours } = useTheme();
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
          width: BOX_SIZE,
          height: BOX_SIZE,
          borderWidth: borderWidths.thick,
          borderColor: props.checked ? colours.primary : colours.outline,
          borderRadius: radii.box,
          backgroundColor: props.checked ? colours.primary : colours.surface,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {props.checked && <Text style={[typeScale.bodyStrong, { color: colours.onPrimary }]}>✓</Text>}
      </View>
      <Text style={[typeScale.body, { flex: 1, color: colours.ink }]}>{props.label}</Text>
    </Pressable>
  );
};
