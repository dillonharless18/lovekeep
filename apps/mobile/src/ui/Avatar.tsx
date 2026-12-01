import { Text, useWindowDimensions, View } from "react-native";
import { avatarColoursOf } from "./colourRoles";
import { initialOf } from "./core";
import { useTheme } from "./ThemeProvider";
import { fonts, type MemberColour } from "./tokens";

const SIZES = { small: 32, large: 44 } as const;
const INITIAL_TO_CIRCLE = 0.42;

export const Avatar = (props: {
  readonly name: string;
  readonly colour: MemberColour | undefined;
  readonly size?: keyof typeof SIZES;
}) => {
  const { background, text } = avatarColoursOf(useTheme(), props.colour);
  const baseSize = SIZES[props.size ?? "small"];
  const size = baseSize * useWindowDimensions().fontScale;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={props.name}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: background,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ color: text, fontFamily: fonts.bodySemiBold, fontSize: baseSize * INITIAL_TO_CIRCLE }}>
        {initialOf(props.name)}
      </Text>
    </View>
  );
};
