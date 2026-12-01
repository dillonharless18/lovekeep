import type { ViewStyle } from "react-native";

// Apple's button doesn't render without an explicit size.
export const providerButtonSize = { width: "100%", height: 48 } as const satisfies ViewStyle;
