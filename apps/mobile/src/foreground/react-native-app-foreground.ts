import type { AppStateStatus } from "react-native";
import type { AppForeground } from "./ports";

export type AppStateChanges = {
  readonly addEventListener: (
    type: "change",
    listener: (state: AppStateStatus) => void,
  ) => { readonly remove: () => void };
};

export const makeReactNativeAppForeground = (appState: AppStateChanges): AppForeground => ({
  onReturn: (listener) => {
    const subscription = appState.addEventListener("change", (state) => {
      if (state === "active") listener();
    });
    return () => subscription.remove();
  },
});
