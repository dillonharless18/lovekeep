import { Pressable, Text } from "react-native";
import { ui } from "./styles";

export const RowButton = (props: {
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={props.accessibilityLabel}
    accessibilityState={{ disabled: props.disabled }}
    disabled={props.disabled}
    onPress={props.onPress}
    hitSlop={8}
  >
    <Text style={ui.link}>{props.label}</Text>
  </Pressable>
);
