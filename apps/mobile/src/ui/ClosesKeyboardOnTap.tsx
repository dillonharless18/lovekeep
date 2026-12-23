import type { ReactNode } from "react";
import { Keyboard, Pressable, type ViewStyle } from "react-native";

export const ClosesKeyboardOnTap = (props: { readonly style: ViewStyle; readonly children: ReactNode }) => (
  <Pressable accessible={false} focusable={false} android_disableSound onPress={Keyboard.dismiss} style={props.style}>
    {props.children}
  </Pressable>
);
