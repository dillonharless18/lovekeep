import { render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { makeFakeKinApi } from "./api/fake-kin-api";
import { makeFakeClock } from "./clock/fake-clock";
import { DepsProvider, type Deps } from "./deps";
import { HouseholdForm } from "./household/HouseholdForm";
import { makeFakeExportSharer } from "./household-data/fake-export-sharer";
import { initI18n } from "./i18n";
import { OnboardingScreen } from "./onboarding/OnboardingScreen";
import { makeFakePushRegistration } from "./push/fake-push-registration";
import { makeFakeAudioRecorder } from "./recording/fake-audio-recorder";
import { makeFakeRecordingUploader } from "./recording/fake-recording-uploader";
import { makeFakeSessionStore } from "./session/fake-session-store";
import { SessionProvider } from "./session/SessionProvider";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import { SignInScreen } from "./sign-in/SignInScreen";
import { ThemeProvider } from "./ui/ThemeProvider";
import { themes, type ThemeScheme } from "./ui/tokens";

beforeAll(async () => {
  await initI18n("en");
});

const audioRecorder = makeFakeAudioRecorder();

const deps: Deps = {
  api: makeFakeKinApi(),
  signInWith: { apple: makeFakeSignIn("apple"), google: makeFakeSignIn("google") },
  sessionStore: makeFakeSessionStore(),
  exportSharer: makeFakeExportSharer(),
  pushRegistration: makeFakePushRegistration(),
  deviceTimeZone: () => "Europe/London",
  clock: makeFakeClock(new Date("2026-12-01T09:00:00.000Z")),
  recordingLeftovers: audioRecorder,
  useAudioRecorder: () => audioRecorder,
  recordingUploader: makeFakeRecordingUploader(() => "refused"),
};

const renderIn = (scheme: ThemeScheme, element: ReactElement) =>
  render(
    <DepsProvider deps={deps}>
      <ThemeProvider scheme={scheme}>
        <SessionProvider>{element}</SessionProvider>
      </ThemeProvider>
    </DepsProvider>,
  );

const styleOf = (element: ReturnType<typeof screen.getByText>) => StyleSheet.flatten(element.props.style) ?? {};

const backgroundsAround = (element: ReturnType<typeof screen.getByText>) => {
  const backgrounds: string[] = [];
  for (let node = element.parent; node; node = node.parent) {
    const background = StyleSheet.flatten(node.props.style)?.backgroundColor;
    if (typeof background === "string" && typeof node.type === "string") backgrounds.push(background);
  }
  return backgrounds;
};

const firstRunScreens = [
  { name: "onboarding", title: "Kin", element: <OnboardingScreen /> },
  { name: "sign-in", title: "Sign in", element: <SignInScreen /> },
  {
    name: "Household setup",
    title: "Set up Kin",
    element: (
      <HouseholdForm
        title="household.setupTitle"
        submitLabel="household.continue"
        showLanguage
        initial={{ yourName: "", yourEmail: "", partnerName: "", partnerEmail: "", language: "en" }}
        submit={async () => undefined}
      />
    ),
  },
];

describe.each(["light", "dark"] as const)("in the %s theme", (scheme) => {
  const { colours } = themes[scheme];

  it.each(firstRunScreens)("the $name screen puts its ink title on the theme's ground", async ({ title, element }) => {
    await renderIn(scheme, element);

    const heading = await screen.findByRole("header", { name: title });
    expect(styleOf(heading).color).toBe(colours.ink);
    expect(backgroundsAround(heading)).toContain(colours.ground);
  });
});
