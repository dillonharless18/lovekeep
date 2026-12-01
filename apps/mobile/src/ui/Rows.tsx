import type { ReactNode } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import { useTheme } from "./ThemeProvider";
import { MIN_TOUCH_TARGET, opacities, radii, spacing, typeScale } from "./tokens";

const TILE_MIN_HEIGHT = 96;

export const Tile = (props: { readonly label: string; readonly icon: ReactNode; readonly onPress: () => void }) => {
  const { colours } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: TILE_MIN_HEIGHT,
        backgroundColor: colours.surface,
        borderRadius: radii.tile,
        padding: spacing.lg,
        justifyContent: "space-between",
        opacity: pressed ? opacities.pressed : 1,
      })}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {props.icon}
      </View>
      <Text style={[typeScale.bodyStrong, { color: colours.ink }]}>{props.label}</Text>
    </Pressable>
  );
};

export const ListRow = (props: {
  readonly title: string;
  readonly detail?: string;
  readonly leading?: ReactNode;
  readonly trailing?: ReactNode;
  readonly tone?: "surface" | "highlight";
  readonly onPress?: () => void;
}) => {
  const { colours } = useTheme();
  const style: ViewStyle = {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colours[props.tone ?? "surface"],
    borderRadius: radii.tile,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  };
  const content = (
    <>
      {props.leading}
      <View style={{ flex: 1 }}>
        <Text style={[typeScale.body, { color: colours.ink }]}>{props.title}</Text>
        {props.detail && <Text style={[typeScale.small, { color: colours.muted }]}>{props.detail}</Text>}
      </View>
      {props.trailing}
    </>
  );
  return props.onPress ? (
    <Pressable accessibilityRole="button" onPress={props.onPress} style={style}>
      {content}
    </Pressable>
  ) : (
    <View style={style}>{content}</View>
  );
};
