import { err, EXPORTS_PER_MINUTE, HouseholdExport, ok } from "@kin/shared";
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
import { makeFakeAppleSignIn } from "./sign-in/fake-apple-sign-in";

beforeAll(async () => {
  await initI18n("en");
});

// The share sheet is faked unless a test brings its own fake to read.
const renderApp = ({
  exportSharer = makeFakeExportSharer(),
  ...deps
}: Omit<Deps, "exportSharer"> & Partial<Pick<Deps, "exportSharer">>) =>
  renderRouter({
    _layout: () => <AppRoot deps={{ ...deps, exportSharer }} />,
    onboarding: OnboardingRoute,
    "sign-in": SignInRoute,
    setup: SetupRoute,
    index: HomeRoute,
    household: HouseholdRoute,
    "your-data": YourDataRoute,
  });

const alexSignsIn = makeFakeAppleSignIn(
  ok({ identityToken: "alex-apple-token", givenName: "Alex" }),
);

const apiKnowingAlex = () => {
  const api = makeFakeKinApi();
  api.registerIdentityToken("alex-apple-token");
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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("Your name"), "Alex");
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Please enter both names.")).toBeOnTheScreen();
  });

  it("is told when an email address doesn't look right", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
    const appleSignIn = makeFakeAppleSignIn(
      ok({ identityToken: "alex-apple-token", givenName: "Alex" }),
      ok({ identityToken: "alex-apple-token" }),
    );
    await renderApp({ api, appleSignIn, sessionStore: makeFakeSessionStore() });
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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore: makeFakeSessionStore() });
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
      appleSignIn: makeFakeAppleSignIn(err("failed")),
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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("without a Household yet goes to setup", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

    expect(await screen.findByLabelText("Your partner's name")).toBeOnTheScreen();
  });

  it("whose session the API no longer accepts is signed out", async () => {
    const sessionStore = makeFakeSessionStore("revoked-session-token");
    await renderApp({ api: apiKnowingAlex(), appleSignIn: alexSignsIn, sessionStore });

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("can retry when Kin can't be reached", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    api.setUnreachable(true);
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

    expect(
      await screen.findByText("We couldn't reach Kin. Please try again."),
    ).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("edits the names and the partner's email", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore, exportSharer });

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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore, exportSharer });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));

    expect(await screen.findByText("This phone couldn't share the file.")).toBeOnTheScreen();
  });

  it("is told to wait after exporting too often", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    for (let i = 0; i < EXPORTS_PER_MINUTE; i++) await api.exportHousehold(sessionToken);
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore, exportSharer });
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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("button", { name: "Delete everything" })).not.toBeOnTheScreen();
    const household = await api.getHousehold(sessionToken);
    expect(household.ok).toBe(true);
  });

  it("is kept, and the partner told, when deleting can't reach Kin", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, appleSignIn: alexSignsIn, sessionStore });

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
