import { Text, useWindowDimensions, View } from "react-native";
import { checkboxColoursOf } from "./colourRoles";
import { pressableOpacityOf } from "./core";
import { Tappable } from "./Tappable";
import { Text as ThemedText } from "./Text";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, borderWidths, radii, sizes, spacing, typeScale } from "./tokens";

const TICK_LINE_HEIGHT = sizes.checkbox - 2 * borderWidths.thick;

export const Checkbox = (props: {
  readonly label: string;
  readonly details?: readonly string[];
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => {
  const theme = useTheme();
  const details = props.details ?? [];
  const box = checkboxColoursOf(theme, props.checked);
  const boxSize = sizes.checkbox * useWindowDimensions().fontScale;
  return (
    <Tappable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: props.checked, disabled: props.disabled }}
      accessibilityLabel={props.label}
      accessibilityValue={details.length > 0 ? { text: details.join(". ") } : undefined}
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
      <View style={{ flex: 1 }}>
        <Text style={[typeScale.body, { color: theme.colours.ink }]}>{props.label}</Text>
        {details.map((detail) => (
          <ThemedText key={detail} variant="small" tone="muted">
            {detail}
          </ThemedText>
        ))}
      </View>
    </Tappable>
  );
};
