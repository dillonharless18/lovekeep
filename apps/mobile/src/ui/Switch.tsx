import { Switch as NativeSwitch } from "react-native";
import { switchColoursOf } from "./colourRoles";
import { useTheme } from "./ThemeProvider";

export const Switch = (props: {
  readonly accessibilityLabel: string;
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
}) => {
  const { off, on, thumb } = switchColoursOf(useTheme());
  return (
    <NativeSwitch
      accessibilityLabel={props.accessibilityLabel}
      value={props.value}
      onValueChange={props.onValueChange}
      trackColor={{ false: off, true: on }}
      thumbColor={thumb}
      ios_backgroundColor={off}
    />
  );
};
