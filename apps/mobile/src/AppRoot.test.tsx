import {
  err,
  EXPORTS_PER_MINUTE,
  HouseholdExport,
  MAX_OPEN_TOPICS,
  ok,
  type IdentityProvider,
} from "@kin/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { makeFakeKinApi } from "./api/fake-kin-api";
import HouseholdRoute from "./app/household";
import HomeRoute from "./app/index";
import OnboardingRoute from "./app/onboarding";
import SetupRoute from "./app/setup";
import SignInRoute from "./app/sign-in";
import YourDataRoute from "./app/your-data";
import { AppRoot, type Deps } from "./AppRoot";
import { makeFakeExportSharer } from "./household-data/fake-export-sharer";
import { initI18n } from "./i18n";
import { makeFakeSessionStore } from "./session/fake-session-store";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import type { ProviderSignIn } from "./sign-in/ports";

beforeAll(async () => {
  await initI18n("en");
});

const alexSignsIn = makeFakeSignIn("apple", {
  outcomes: [ok({ identityToken: "alex-apple-token", givenName: "Alex" })],
});
const googleUnavailable = makeFakeSignIn("google", { available: false });

// Unless a test says otherwise, Alex signs in with Apple, Google isn't on
// offer, and the share sheet is faked (a test can bring its own fake to read).
const renderApp = ({
  exportSharer = makeFakeExportSharer(),
  signInWith,
  ...deps
}: Omit<Deps, "exportSharer" | "signInWith"> &
  Partial<Pick<Deps, "exportSharer">> & {
    readonly signInWith?: Partial<Record<IdentityProvider, ProviderSignIn>>;
  }) =>
  renderRouter({
    _layout: () => (
      <AppRoot
        deps={{
          ...deps,
          exportSharer,
          signInWith: { apple: alexSignsIn, google: googleUnavailable, ...signInWith },
        }}
      />
    ),
    onboarding: OnboardingRoute,
    "sign-in": SignInRoute,
    setup: SetupRoute,
    index: HomeRoute,
    household: HouseholdRoute,
    "your-data": YourDataRoute,
  });

const apiKnowingAlex = () => {
  const api = makeFakeKinApi();
  api.registerIdentityToken("alex-apple-token", "apple");
  return api;
};

// A returning user's device: signed in, and optionally with a Household.
const signedInDevice = async (options: { withHousehold: boolean }) => {
  const api = apiKnowingAlex();
  const signedIn = await api.signIn({ provider: "apple", identityToken: "alex-apple-token" });
  if (!signedIn.ok) throw new Error(signedIn.error);
  const { sessionToken } = signedIn.value;
  if (options.withHousehold) {
    await api.setUpHousehold(sessionToken, { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en" });
  }
  return { api, sessionToken, sessionStore: makeFakeSessionStore(sessionToken) };
};

describe("a new user", () => {
  it("reads onboarding, signs in with Apple, sets up the Household and lands home", async () => {
    const api = apiKnowingAlex();
    const sessionStore = makeFakeSessionStore();
    await renderApp({ api, sessionStore });

    expect(await screen.findByText(/only records after you both say it's OK/)).toBeOnTheScreen();
    expect(screen.getByText(/deleted once they've been transcribed/)).toBeOnTheScreen();
    expect(screen.getByText(/never used to train AI models/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));

    // Apple shared the name on this first sign-in, so it's filled in.
    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Your partner's name"), "Sam");
    await fireEvent.changeText(
      screen.getByLabelText("Your partner's email (optional)"),
      "sam@example.com",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    const sessionToken = await sessionStore.load();
    expect(sessionToken).toBeDefined();
    const household = await api.getHousehold(sessionToken ?? "");
    expect(household.ok && household.value.members[1]).toMatchObject({
      name: "Sam",
      email: "sam@example.com",
      linked: false,
    });
  });

  it("is asked for both names before the Household is set up", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("Your name"), "Alex");
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Please enter both names.")).toBeOnTheScreen();
  });

  it("is told when an email address doesn't look right", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("Your name"), "Alex");
    await fireEvent.changeText(screen.getByLabelText("Your partner's name"), "Sam");
    await fireEvent.changeText(
      screen.getByLabelText("Your partner's email (optional)"),
      "sam at example",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("That email address doesn't look right.")).toBeOnTheScreen();
  });

  it("keeps Apple's name when the first sign-in can't reach Kin", async () => {
    const api = apiKnowingAlex();
    // Apple shares the name on the first sign-in only.
    const appleSignIn = makeFakeSignIn("apple", {
      outcomes: [
        ok({ identityToken: "alex-apple-token", givenName: "Alex" }),
        ok({ identityToken: "alex-apple-token" }),
      ],
    });
    await renderApp({
      api,
      signInWith: { apple: appleSignIn },
      sessionStore: makeFakeSessionStore(),
    });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));

    api.setUnreachable(true);
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
    expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Sign in with Apple" }));

    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
  });

  it("keeps Apple's name when loading the new Household can't reach Kin", async () => {
    const api = apiKnowingAlex();
    await renderApp({ api, sessionStore: makeFakeSessionStore() });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));

    api.setUnreachable(new Set(["getHousehold"]));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
    expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
  });

  it("is told when Apple sign-in fails, and stays signed out", async () => {
    const sessionStore = makeFakeSessionStore();
    await renderApp({
      api: apiKnowingAlex(),
      signInWith: { apple: makeFakeSignIn("apple", { outcomes: [err("failed")] }) },
      sessionStore,
    });

    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));

    expect(
      await screen.findByText("Sign in didn't work. Please try again."),
    ).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });
});

describe("a returning user", () => {
  it("with a Household goes straight home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("without a Household yet goes to setup", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, sessionStore });

    expect(await screen.findByLabelText("Your partner's name")).toBeOnTheScreen();
  });

  it("whose session the API no longer accepts is signed out", async () => {
    const sessionStore = makeFakeSessionStore("revoked-session-token");
    await renderApp({ api: apiKnowingAlex(), sessionStore });

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("can retry when Kin can't be reached", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    api.setUnreachable(true);
    await renderApp({ api, sessionStore });

    expect(
      await screen.findByText("We couldn't reach Kin. Please try again."),
    ).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("edits the names and the partner's email", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Edit names" }));
    await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Samuel");
    await fireEvent.changeText(
      screen.getByLabelText("Your partner's email (optional)"),
      "samuel@example.com",
    );
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Welcome, Alex & Samuel")).toBeOnTheScreen();
    const household = await api.getHousehold(sessionToken);
    expect(household.ok && household.value.members[1]?.email).toBe("samuel@example.com");
  });
});

describe("a partner's data", () => {
  const openYourData = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
  };

  it("exports as one file handed to the share sheet", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const exportSharer = makeFakeExportSharer();
    await renderApp({ api, sessionStore, exportSharer });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));

    await waitFor(() => expect(exportSharer.shared()).toHaveLength(1));
    const [file] = exportSharer.shared();
    expect(file?.name).toBe("kin-export-2026-11-01.json");
    const exported = HouseholdExport.parse(JSON.parse(file?.contents ?? ""));
    expect(exported.household.members.map(({ name }) => name)).toEqual(["Alex", "Sam"]);
  });

  it("is told when the phone can't share the export", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const exportSharer = makeFakeExportSharer();
    exportSharer.setAvailable(false);
    await renderApp({ api, sessionStore, exportSharer });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));

    expect(await screen.findByText("This phone couldn't share the file.")).toBeOnTheScreen();
  });

  it("is told to wait after exporting too often", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    for (let i = 0; i < EXPORTS_PER_MINUTE; i++) await api.exportHousehold(sessionToken);
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));

    expect(
      await screen.findByText("You've exported a few times just now. Please wait a minute and try again."),
    ).toBeOnTheScreen();
  });

  it("leaves no export on the phone once deleted, even one a share left behind", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const exportSharer = makeFakeExportSharer();
    exportSharer.cutOffShares();
    await renderApp({ api, sessionStore, exportSharer });
    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));
    await waitFor(() => expect(exportSharer.leftovers()).toHaveLength(1));

    await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete everything" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(exportSharer.leftovers()).toEqual([]);
  });

  it("is deleted after confirming, which signs the phone out", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    expect(await screen.findByText(/can't be undone/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Delete everything" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
    expect(await api.getHousehold(sessionToken)).toEqual({ ok: false, error: "signed-out" });
  });

  it("is kept when the partner backs out of deleting", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Delete everything" })).not.toBeOnTheScreen();
    const household = await api.getHousehold(sessionToken);
    expect(household.ok).toBe(true);
  });

  it("is kept, and the partner told, when deleting can't reach Kin", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    api.setUnreachable(new Set(["deleteHousehold"]));
    await fireEvent.press(screen.getByRole("button", { name: "Delete everything" }));

    expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();
    expect(await sessionStore.load()).toBe(sessionToken);
    api.setUnreachable(false);
    expect((await api.getHousehold(sessionToken)).ok).toBe(true);
  });
});

describe("signing in with Google", () => {
  const alexSignsInWithGoogle = makeFakeSignIn("google", {
    outcomes: [ok({ identityToken: "alex-google-token", givenName: "Alex" })],
  });
  const appleUnavailable = makeFakeSignIn("apple", { available: false });

  const apiKnowingAlexOnGoogle = () => {
    const api = makeFakeKinApi();
    api.registerIdentityToken("alex-google-token", "google");
    return api;
  };

  const openSignIn = async (
    signInWith: Partial<Record<IdentityProvider, ProviderSignIn>>,
    api = apiKnowingAlexOnGoogle(),
    sessionStore = makeFakeSessionStore(),
  ) => {
    await renderApp({ api, signInWith, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));
  };

  it("sets up the Household and lands home, with Google's name filled in", async () => {
    const sessionStore = makeFakeSessionStore();
    await openSignIn({ google: alexSignsInWithGoogle }, apiKnowingAlexOnGoogle(), sessionStore);

    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Your partner's name"), "Sam");
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeDefined();
  });

  it("returns to the same Household when the same Google account signs in on a new device", async () => {
    const api = apiKnowingAlexOnGoogle();
    const firstDevice = await api.signIn({ provider: "google", identityToken: "alex-google-token" });
    if (!firstDevice.ok) throw new Error(firstDevice.error);
    await api.setUpHousehold(firstDevice.value.sessionToken, {
      yourName: "Alex",
      otherMembers: [{ name: "Sam" }],
      language: "en",
    });

    await openSignIn({ google: alexSignsInWithGoogle }, api);
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Google" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("shows Sign in with Apple first, above Sign in with Google", async () => {
    await openSignIn({ google: alexSignsInWithGoogle });

    await screen.findByRole("button", { name: "Sign in with Google" });
    const order = screen
      .getAllByText(/^Sign in with (Apple|Google)$/)
      .map((label) => label.props.children);
    expect(order).toEqual(["Sign in with Apple", "Sign in with Google"]);
  });

  it("offers only Apple where Google sign-in isn't available, such as Expo Go", async () => {
    await openSignIn({ google: googleUnavailable });

    expect(await screen.findByRole("button", { name: "Sign in with Apple" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeOnTheScreen();
    expect(screen.queryByText(/isn't available/)).not.toBeOnTheScreen();
  });

  it("doesn't offer Google where Apple sign-in isn't available", async () => {
    await openSignIn({ apple: appleUnavailable, google: alexSignsInWithGoogle });

    expect(await screen.findByText("Sign-in isn't available on this device.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeOnTheScreen();
  });

  it("treats a provider whose availability check fails as unavailable", async () => {
    await openSignIn({ google: makeFakeSignIn("google", { available: "check-fails" }) });

    expect(await screen.findByRole("button", { name: "Sign in with Apple" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeOnTheScreen();
  });

  it("offers no sign-in when Apple's availability check fails, Google included", async () => {
    await openSignIn({
      apple: makeFakeSignIn("apple", { available: "check-fails" }),
      google: alexSignsInWithGoogle,
    });

    expect(await screen.findByText("Sign-in isn't available on this device.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Sign in with Google" })).not.toBeOnTheScreen();
  });

  it("says sign-in isn't available when neither provider is", async () => {
    await openSignIn({ apple: appleUnavailable, google: googleUnavailable });

    expect(await screen.findByText("Sign-in isn't available on this device.")).toBeOnTheScreen();
  });

  it("is told when Google sign-in fails, and stays signed out", async () => {
    const sessionStore = makeFakeSessionStore();
    await openSignIn(
      { google: makeFakeSignIn("google", { outcomes: [err("failed")] }) },
      apiKnowingAlexOnGoogle(),
      sessionStore,
    );
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Google" }));

    expect(await screen.findByText("Sign in didn't work. Please try again.")).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });
});

describe("the Topic Inbox", () => {
  // The Topics on the home screen, top to bottom.
  const topicsOnScreen = () => screen.queryAllByTestId("topic-text").map((node) => node.props.children);

  // The Topics as Kin holds them, in order.
  const topicsKept = async (api: ReturnType<typeof apiKnowingAlex>, sessionToken: string) => {
    const listed = await api.listTopics(sessionToken);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.topics;
  };

  // A returning user's device whose inbox already holds these Topics.
  const deviceWithTopics = async (...texts: readonly string[]) => {
    const device = await signedInDevice({ withHousehold: true });
    for (const text of texts) await device.api.addTopic(device.sessionToken, { text, private: false });
    return device;
  };

  it("quick-adds a Topic from home, then clears the field for the next", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    expect(await screen.findByText(/Nothing to talk about yet/)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("New topic"), "Plan a weekend away");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
    expect(screen.getByLabelText("New topic").props.value).toBe("");
    expect(await topicsKept(api, sessionToken)).toMatchObject([
      { text: "Plan a weekend away", private: false },
    ]);
  });

  it("adds a private Topic, marked as private", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Feeling stretched at work");
    await fireEvent(screen.getByRole("switch", { name: "Make it private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Feeling stretched at work")).toBeOnTheScreen();
    expect(screen.getByText("Private")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([
      { text: "Feeling stretched at work", private: true },
    ]);
  });

  it("is asked to type something before adding", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "   ");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Type something to talk about first.")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toEqual([]);
  });

  it("keeps what was typed, and says so, when adding can't reach Kin", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["addTopic"]));

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Plan a weekend away");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();
    expect(screen.getByLabelText("New topic").props.value).toBe("Plan a weekend away");
    api.setUnreachable(false);
    expect(await topicsKept(api, sessionToken)).toEqual([]);
  });

  it("shows the Topics already in the inbox", async () => {
    const { api, sessionStore } = await deviceWithTopics("Plan a weekend away", "Daycare costs");
    await renderApp({ api, sessionStore });

    await screen.findByText("Daycare costs");
    expect(topicsOnScreen()).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("edits a Topic and marks it private", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Daycare");
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Daycare”" }));
    await fireEvent.changeText(screen.getByLabelText("Edit topic"), "Daycare costs");
    await fireEvent(screen.getByRole("switch", { name: "Private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Edit topic")).not.toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Daycare costs", private: true }]);
  });

  it("leaves a Topic as it was when editing is cancelled", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Daycare");
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Daycare”" }));
    await fireEvent.changeText(screen.getByLabelText("Edit topic"), "Something else");
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByText("Daycare")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Daycare" }]);
  });

  it("removes a Topic", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Plan a weekend away", "Daycare costs");
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Remove “Plan a weekend away”" }));

    await waitFor(() => expect(topicsOnScreen()).toEqual(["Daycare costs"]));
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Daycare costs" }]);
  });

  it("reorders Topics a place at a time", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics(
      "Plan a weekend away",
      "Daycare costs",
      "Swim lessons",
    );
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Move “Swim lessons” up" }));
    await waitFor(() =>
      expect(topicsOnScreen()).toEqual(["Plan a weekend away", "Swim lessons", "Daycare costs"]),
    );
    await fireEvent.press(screen.getByRole("button", { name: "Move “Plan a weekend away” down" }));

    await waitFor(() =>
      expect(topicsOnScreen()).toEqual(["Swim lessons", "Plan a weekend away", "Daycare costs"]),
    );
    expect((await topicsKept(api, sessionToken)).map(({ text }) => text)).toEqual([
      "Swim lessons",
      "Plan a weekend away",
      "Daycare costs",
    ]);
    // The ends can't move further.
    expect(screen.queryByRole("button", { name: "Move “Swim lessons” up" })).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Move “Daycare costs” down" })).not.toBeOnTheScreen();
  });

  it("is told when the inbox is full", async () => {
    const texts = Array.from({ length: MAX_OPEN_TOPICS }, (_, i) => `Topic ${i}`);
    const { api, sessionStore } = await deviceWithTopics(...texts);
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "One more");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText(/Your list is full/)).toBeOnTheScreen();
  });

  it("signs the phone out when a Topic call finds the session gone", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    await screen.findByText("Daycare costs");
    // Another phone deleted the account, which ends this session.
    await api.deleteHousehold(sessionToken);

    await fireEvent.changeText(screen.getByLabelText("New topic"), "Plan a weekend away");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("can try loading the inbox again when Kin can't be reached", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    api.setUnreachable(new Set(["listTopics"]));
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
  });
});
