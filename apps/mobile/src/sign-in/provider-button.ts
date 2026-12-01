import type { ViewStyle } from "react-native";

// Apple's button doesn't render without an explicit size, and Google's matches it so neither is more prominent.
export const providerButtonSize = { width: "100%", height: 48 } as const satisfies ViewStyle;
