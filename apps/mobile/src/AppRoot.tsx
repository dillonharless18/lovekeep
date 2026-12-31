import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactElement } from "react";
import { DepsProvider, type Deps } from "./deps";
import { showsBack, wayBackFrom } from "./navigation/core";
import { FollowNotificationTaps } from "./push/FollowNotificationTaps";
import { RecordingNotesProvider } from "./recording/RecordingNotesProvider";
import { SessionProvider, useSession } from "./session/SessionProvider";
import { StillSignedIn } from "./session/StillSignedIn";
import { Screen } from "./ui/Surfaces";
import { StandingNoticeProvider } from "./ui/StandingNotice";
import { ThemeProvider } from "./ui/ThemeProvider";
import { UnreachableNotice } from "./ui/UnreachableNotice";
import { WayBackProvider } from "./ui/WayBack";

const redirectFor = {
  "signed-out": "/onboarding",
  "needs-setup": "/setup",
  ready: "/",
} as const;

const withWayBack = (screen: {
  readonly route: { readonly name: string };
  readonly navigation: { readonly canGoBack: () => boolean; readonly goBack: () => void };
  readonly children: ReactElement;
}) => {
  const { navigation } = screen;
  const goBack = () => {
    switch (wayBackFrom({ canGoBack: navigation.canGoBack() }).kind) {
      case "back":
        return navigation.goBack();
      case "home":
        return router.replace("/");
    }
  };
  return (
    <StandingNoticeProvider value={<StillSignedIn />}>
      <WayBackProvider goBack={showsBack(screen.route.name) ? goBack : undefined}>{screen.children}</WayBackProvider>
    </StandingNoticeProvider>
  );
};

const Screens = () => {
  const { state, retry } = useSession();

  if (state.status === "loading") return null;
  if (state.status === "unreachable") {
    return (
      <Screen>
        <UnreachableNotice onRetry={retry} />
      </Screen>
    );
  }

  const redirectTo = redirectFor[state.status];
  return (
    <Stack screenOptions={{ headerShown: false }} screenLayout={withWayBack}>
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
        <Stack.Screen name="love-languages" />
        <Stack.Screen name="choose-love-languages" />
        <Stack.Screen name="invite-partner" />
        <Stack.Screen name="join-code" />
        <Stack.Screen name="schedule" />
        <Stack.Screen name="agenda" />
        <Stack.Screen name="consent" />
        <Stack.Screen name="record" />
        <Stack.Screen name="your-data" />
        <Stack.Screen name="important-dates" />
        <Stack.Screen name="meetings" />
        <Stack.Screen name="summary" />
        <Stack.Screen name="transcript" />
        <Stack.Screen name="action-items" />
      </Stack.Protected>
    </Stack>
  );
};

export const AppRoot = ({ deps }: { deps: Deps }) => (
  <DepsProvider deps={deps}>
    <ThemeProvider>
      <SessionProvider>
        <RecordingNotesProvider>
          <Screens />
        </RecordingNotesProvider>
        <FollowNotificationTaps />
        <StatusBar style="auto" />
      </SessionProvider>
    </ThemeProvider>
  </DepsProvider>
);
