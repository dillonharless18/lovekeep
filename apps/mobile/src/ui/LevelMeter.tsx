import { View } from "react-native";
import { meterColourOf } from "./colourRoles";
import type { MeterBars } from "./core";
import { useTheme } from "./ThemeProvider";
import { radii, sizes, type MemberColour } from "./tokens";

export const LevelMeter = (props: { readonly bars: MeterBars; readonly colour: MemberColour | undefined }) => {
  const barColour = meterColourOf(useTheme(), props.colour);
  if (props.bars.length === 0) return null;
  return (
    <View
      testID="level-meter"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: sizes.levelMeter.height, flexDirection: "row", alignItems: "flex-end", gap: sizes.levelMeter.gap }}
    >
      {props.bars.map((level, position) => (
        <View
          key={position}
          style={{
            width: sizes.levelMeter.barWidth,
            height: Math.max(sizes.levelMeter.barMinHeight, level * sizes.levelMeter.height),
            borderRadius: radii.pill,
            backgroundColor: barColour,
          }}
        />
      ))}
    </View>
  );
};
