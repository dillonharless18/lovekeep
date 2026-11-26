import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DepsProvider, type Deps } from "./deps";
import { OfflineHouseholdScreen } from "./offline/OfflineHouseholdScreen";
import { SessionProvider, useSession } from "./session/SessionProvider";
import { ui } from "./ui/styles";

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
  if (state.status === "offline") return <OfflineHouseholdScreen saved={state.household} retry={retry} />;
  if (state.status === "unreachable") {
    return (
      <View style={styles.centered}>
        <Text style={styles.message}>{t("common.unreachable")}</Text>
        <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
          <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
        </Pressable>
      </View>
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
        <Stack.Screen name="your-data" />
        <Stack.Screen name="important-dates" />
      </Stack.Protected>
    </Stack>
  );
};

export const AppRoot = ({ deps }: { deps: Deps }) => (
  <DepsProvider deps={deps}>
    <SessionProvider>
      <Screens />
      <StatusBar style="auto" />
    </SessionProvider>
  </DepsProvider>
);

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 },
  message: { fontSize: 17, textAlign: "center" },
  retry: { ...ui.button, paddingHorizontal: 20 },
});
