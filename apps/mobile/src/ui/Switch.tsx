import { Keyboard, Switch as NativeSwitch } from "react-native";
import { switchColoursOf } from "./colourRoles";
import { useTheme } from "./ThemeProvider";

export const Switch = (props: {
  readonly accessibilityLabel: string;
  readonly value: boolean;
  readonly disabled?: boolean;
  readonly onValueChange: (value: boolean) => void;
}) => {
  const { off, on, thumb } = switchColoursOf(useTheme());
  return (
    <NativeSwitch
      accessibilityLabel={props.accessibilityLabel}
      value={props.value}
      disabled={props.disabled}
      onValueChange={(value) => {
        Keyboard.dismiss();
        props.onValueChange(value);
      }}
      trackColor={{ false: off, true: on }}
      thumbColor={thumb}
      ios_backgroundColor={off}
    />
  );
};
