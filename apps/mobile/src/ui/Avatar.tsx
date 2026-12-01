import { Text, useWindowDimensions, View } from "react-native";
import { avatarColoursOf } from "./colourRoles";
import { initialOf } from "./core";
import { useTheme } from "./ThemeProvider";
import { fonts, sizes, spacing, type AvatarSize, type MemberColour } from "./tokens";

export const Avatar = (props: {
  readonly name: string;
  readonly colour: MemberColour | undefined;
  readonly size?: AvatarSize;
}) => {
  const { background, text } = avatarColoursOf(useTheme(), props.colour);
  const baseSize = sizes.avatar[props.size ?? "small"];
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
      <Text style={{ color: text, fontFamily: fonts.bodySemiBold, fontSize: baseSize * sizes.avatarInitialRatio }}>
        {initialOf(props.name)}
      </Text>
    </View>
  );
};

export const AvatarGroup = (props: {
  readonly members: readonly { readonly name: string; readonly colour: MemberColour | undefined }[];
  readonly size?: AvatarSize;
}) => (
  <View
    importantForAccessibility="no-hide-descendants"
    accessibilityElementsHidden
    style={{ flexDirection: "row", gap: spacing.sm }}
  >
    {props.members.map(({ name, colour }, position) => (
      <Avatar key={position} name={name} colour={colour} size={props.size} />
    ))}
  </View>
);
