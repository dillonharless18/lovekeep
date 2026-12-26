import * as ReactNative from "react-native";

// react-native loads each component on first use, which would count against the first test's time limit; an import has none.
export const loadedBeforeTheFirstTest = [
  ReactNative.Keyboard,
  ReactNative.Modal,
  ReactNative.Pressable,
  ReactNative.ScrollView,
  ReactNative.Switch,
  ReactNative.Text,
  ReactNative.TextInput,
  ReactNative.View,
];
