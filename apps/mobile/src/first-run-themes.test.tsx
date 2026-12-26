import { render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { DepsProvider } from "./deps";
import { makeFakeDeps } from "./fake-deps";
import { HouseholdForm } from "./household/HouseholdForm";
import { initI18n } from "./i18n";
import { OnboardingScreen } from "./onboarding/OnboardingScreen";
import { SessionProvider } from "./session/SessionProvider";
import { SignInScreen } from "./sign-in/SignInScreen";
import { backgroundsAround } from "./ui/backgrounds-around";
import { ThemeProvider } from "./ui/ThemeProvider";
import { themes, type ThemeScheme } from "./ui/tokens";

beforeAll(async () => {
  await initI18n("en");
});

const renderIn = (scheme: ThemeScheme, element: ReactElement) =>
  render(
    <DepsProvider deps={makeFakeDeps()}>
      <ThemeProvider scheme={scheme}>
        <SessionProvider>{element}</SessionProvider>
      </ThemeProvider>
    </DepsProvider>,
  );

const firstRunScreens = [
  { name: "onboarding", title: "Lovekeep", element: <OnboardingScreen /> },
  { name: "sign-in", title: "Sign in", element: <SignInScreen /> },
  {
    name: "Household setup",
    title: "Set up Lovekeep",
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
    expect(heading).toHaveStyle({ color: colours.ink });
    expect(backgroundsAround(heading)).toContain(colours.ground);
  });
});
