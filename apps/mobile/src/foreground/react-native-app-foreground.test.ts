import type { AppStateStatus } from "react-native";
import { makeReactNativeAppForeground, type AppStateChanges } from "./react-native-app-foreground";

const makeStandInAppState = () => {
  const listeners = new Set<(state: AppStateStatus) => void>();
  const addEventListener: AppStateChanges["addEventListener"] = (_type, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) };
  };
  return { addEventListener, becomes: (state: AppStateStatus) => listeners.forEach((listener) => listener(state)) };
};

it("tells its listener each time Lovekeep comes back to the front, until it stops listening", () => {
  const appState = makeStandInAppState();
  let returns = 0;
  const stop = makeReactNativeAppForeground(appState).onReturn(() => (returns += 1));

  appState.becomes("inactive");
  appState.becomes("background");
  expect(returns).toBe(0);
  appState.becomes("active");
  expect(returns).toBe(1);

  stop();
  appState.becomes("active");
  expect(returns).toBe(1);
});
