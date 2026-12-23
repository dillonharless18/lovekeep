import { Keyboard, Pressable, type PressableProps } from "react-native";

export const Tappable = (props: PressableProps & { readonly onPress: () => void }) => (
  <Pressable
    {...props}
    onPress={() => {
      Keyboard.dismiss();
      props.onPress();
    }}
  />
);
