import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { DepsProvider, type Deps } from "./deps";
import { SessionProvider, useSession } from "./session/SessionProvider";
import { Button } from "./ui/Button";
import { Notice, Screen } from "./ui/Surfaces";
import { ThemeProvider } from "./ui/ThemeProvider";

export type { Deps };

const redirectFor = {
  "signed-out": "/onboarding",
  "needs-setup": "/setup",
  ready: "/",
} as const;

const Screens = () => {
  const { t } = useTranslation();
  const { state, retry } = useSession();

  if (state.status === "loading") return null;
  if (state.status === "unreachable") {
    return (
      <Screen>
        <Notice tone="error" message={t("common.unreachable")} />
        <Button label={t("common.retry")} onPress={retry} />
      </Screen>
    );
  }

  const redirectTo = redirectFor[state.status];
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={state.status === "signed-out"} redirectTo={redirectTo}>
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === "needs-setup"} redirectTo={redirectTo}>
        <Stack.Screen name="setup" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === "ready"} redirectTo={redirectTo}>
        <Stack.Screen name="index" />
        <Stack.Screen name="household" />
        <Stack.Screen name="schedule" />
        <Stack.Screen name="agenda" />
        <Stack.Screen name="consent" />
        <Stack.Screen name="record" />
        <Stack.Screen name="your-data" />
        <Stack.Screen name="important-dates" />
      </Stack.Protected>
    </Stack>
  );
};

export const AppRoot = ({ deps }: { deps: Deps }) => (
  <DepsProvider deps={deps}>
    <ThemeProvider>
      <SessionProvider>
        <Screens />
        <StatusBar style="auto" />
      </SessionProvider>
    </ThemeProvider>
  </DepsProvider>
);
