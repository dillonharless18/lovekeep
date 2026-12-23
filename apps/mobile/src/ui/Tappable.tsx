import { Pressable, type PressableProps } from "react-native";

export const Tappable = (props: PressableProps & { readonly onPress: () => void }) => <Pressable {...props} />;
