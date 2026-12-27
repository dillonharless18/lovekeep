import {
  type ActionItemView,
  ActionItemId,
  DecisionId,
  MeetingId,
  MemoryId,
  PAST_MEETINGS_PAGE_SIZE,
  err,
  EXPORTS_PER_MINUTE,
  HouseholdExport,
  MAX_MEETINGS_PER_DAY,
  MAX_OPEN_TOPICS,
  MAX_PROCESSING_ATTEMPTS,
  ok,
  type IdentityProvider,
  type ProcessingFailureReason,
} from "@lovekeep/shared";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";
import * as ReactNative from "react-native";
import { makeFakeLovekeepApi } from "./api/fake-lovekeep-api";
import type { LovekeepApi } from "./api/ports";
import { makeFakePhoneIdStore } from "./phone/fake-phone-id-store";
import { makeThisPhone } from "./phone/this-phone";
import { makeFakeRecordingUploader } from "./recording/fake-recording-uploader";
import { makeFakeAppForeground } from "./foreground/fake-app-foreground";
import { makeFakeClock, type FakeClock } from "./clock/fake-clock";
import type { Deps } from "./deps";
import { makeFakeDeps, type FakeDepsOverrides } from "./fake-deps";
import { makeFakeExportSharer } from "./household-data/fake-export-sharer";
import { initI18n } from "./i18n";
import { makeFakeNotificationTaps } from "./push/fake-notification-taps";
import { FAKE_DEVICE_TOKEN, makeFakePushRegistration } from "./push/fake-push-registration";
import { makeFakeAudioRecorder, type FakeAudioRecorder } from "./recording/fake-audio-recorder";
import { uploadUnderWay } from "./recording/upload-under-way";
import { makeFakeSessionStore } from "./session/fake-session-store";
import { makeFakeSignIn } from "./sign-in/fake-sign-in";
import { ancestorsOf } from "./test-support/ancestors";
import { pickOnPhone, pickTimeOnPhone } from "./test-support/phone-picker";
import { renderAppWith } from "./test-support/render-app";
import { backgroundsAround } from "./ui/backgrounds-around";
import { themes, type ThemeScheme } from "./ui/tokens";
import type { ProviderSignIn } from "./sign-in/ports";

beforeAll(async () => {
  await initI18n("en");
});

const { setImmediate: realSetImmediate } = jest.requireActual<typeof import("timers")>("timers");

type UrlListener = (event: { url: string }) => void;
const listenersExpoRouterRegisters = new Set<UrlListener>();

const keepListenersFromStubbedLinking = () =>
  jest
    .spyOn(jest.requireMock<typeof import("expo-linking")>("expo-linking"), "addEventListener")
    .mockImplementation((_type, listener) => {
      listenersExpoRouterRegisters.add(listener);
      return { remove: () => listenersExpoRouterRegisters.delete(listener) };
    });

beforeAll(keepListenersFromStubbedLinking);

const openLink = (url: string) =>
  act(async () => {
    for (const listener of listenersExpoRouterRegisters) listener({ url });
  });

let phoneClock: FakeClock;
afterEach(() => uploadUnderWay.release());

beforeEach(() => {
  phoneClock = makeFakeClock(new Date("2026-11-21T15:00:00.000Z"));
});
const aSecondPasses = () => phoneClock.advance(1000);

const expectAnswersInOrder = (
  question: ReturnType<typeof within>,
  [safe, destructive]: readonly [safe: string, destructive: string],
  scheme: ThemeScheme = "light",
) => {
  const { colours } = themes[scheme];
  const [first, second, ...others] = question.getAllByRole("button");
  expect(first).toHaveAccessibleName(safe);
  expect(first).toHaveStyle({ backgroundColor: colours.fill });
  expect(second).toHaveAccessibleName(destructive);
  expect(second).toHaveStyle({ backgroundColor: colours.destructive });
  expect(others).toEqual([]);
};

const confirmDeletingEverything = async () => {
  const confirm = await screen.findByRole("button", { name: "Delete everything" });
  aSecondPasses();
  await fireEvent.press(confirm);
};

const alexSignsIn = makeFakeSignIn("apple", {
  outcomes: [ok({ identityToken: "alex-apple-token", givenName: "Alex" })],
});
const googleUnavailable = makeFakeSignIn("google", { available: false });

const renderApp = ({
  signInWith,
  openedAt = "/",
  ...overrides
}: FakeDepsOverrides & Pick<Deps, "api" | "sessionStore"> & { readonly openedAt?: string }) => {
  const deps = makeFakeDeps({
    clock: phoneClock,
    ...overrides,
    signInWith: { apple: alexSignsIn, google: googleUnavailable, ...signInWith },
  });
  return renderAppWith(deps, { openedAt });
};

const apiKnowingAlex = (now?: () => Date) => {
  const api = makeFakeLovekeepApi(now ? { now } : {});
  api.registerIdentityToken("alex-apple-token", "apple");
  return api;
};

const signedInDevice = async (options: { withHousehold: boolean; now?: () => Date }) => {
  const api = apiKnowingAlex(options.now);
  const signedIn = await api.signIn({ provider: "apple", identityToken: "alex-apple-token" });
  if (!signedIn.ok) throw new Error(signedIn.error);
  const { sessionToken } = signedIn.value;
  if (options.withHousehold) {
    await api.setUpHousehold(sessionToken, {
      yourName: "Alex",
      otherMembers: [{ name: "Sam" }],
      language: "en",
      timeZone: "America/New_York",
    });
  }
  return { api, sessionToken, sessionStore: makeFakeSessionStore(sessionToken) };
};

const HOME_TILES = {
  agenda: "Agenda",
  toTalkAbout: "To talk about",
  schedule: "Schedule",
  importantDates: "Important dates",
  pastMeetings: "Past meetings",
  actionItems: "Who's doing what",
} as const;

const SCHEMES = ["light", "dark"] as const satisfies readonly ThemeScheme[];

const overrideTheSchemeJestExpoPinsToLight = (scheme: ThemeScheme) =>
  jest.spyOn(ReactNative, "useColorScheme").mockReturnValue(scheme);

const inThePhonesTheme = async (scheme: ThemeScheme, run: () => Promise<void>) => {
  const phoneScheme = overrideTheSchemeJestExpoPinsToLight(scheme);
  try {
    await run();
  } finally {
    phoneScheme.mockRestore();
  }
};

const expectInkOnGround = (scheme: ThemeScheme, text: ReturnType<typeof screen.getByRole>) => {
  expect(text).toHaveStyle({ color: themes[scheme].colours.ink });
  expect(backgroundsAround(text)).toContain(themes[scheme].colours.ground);
};

describe("a new user", () => {
  it("reads onboarding, signs in with Apple, sets up the Household and lands home", async () => {
    const api = apiKnowingAlex();
    const sessionStore = makeFakeSessionStore();
    await renderApp({ api, sessionStore, deviceTimeZone: () => "Europe/London" });

    expect(await screen.findByText(/only records after you both say it's OK/)).toBeOnTheScreen();
    expect(screen.getByText(/deleted once they've been transcribed/)).toBeOnTheScreen();
    expect(screen.getByText(/never used to train AI models/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));

    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Your email (optional)"), "alex@example.com");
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
    expect(household.ok && household.value.members[0]?.email).toBe("alex@example.com");
    expect(household.ok && household.value.timeZone).toBe("Europe/London");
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

  it("keeps Apple's name when the first sign-in can't reach Lovekeep", async () => {
    const api = apiKnowingAlex();
    const appleNamesAlexOnTheFirstSignInOnly = makeFakeSignIn("apple", {
      outcomes: [
        ok({ identityToken: "alex-apple-token", givenName: "Alex" }),
        ok({ identityToken: "alex-apple-token" }),
      ],
    });
    await renderApp({
      api,
      signInWith: { apple: appleNamesAlexOnTheFirstSignInOnly },
      sessionStore: makeFakeSessionStore(),
    });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));

    api.setUnreachable(true);
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Sign in with Apple" }));

    expect(await screen.findByDisplayValue("Alex")).toBeOnTheScreen();
  });

  it("keeps Apple's name when loading the new Household can't reach Lovekeep", async () => {
    const api = apiKnowingAlex();
    await renderApp({ api, sessionStore: makeFakeSessionStore() });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));

    api.setUnreachable(new Set(["getHousehold"]));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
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

  it("sees on home how many new Topics each Member added and an Important date coming up", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await api.addTopic(sessionToken, { text: "Car insurance renews", private: false });
    await api.addImportantDate(sessionToken, { kind: "birthday", title: "Mum", month: 11, day: 5, leadTimeDays: 14 });
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("2 from Alex")).toBeOnTheScreen();
    expect(screen.queryByText("0 from Sam")).not.toBeOnTheScreen();
    expect(screen.getByText("Birthday soon")).toBeOnTheScreen();
    expect(screen.getByText("No meeting scheduled yet")).toBeOnTheScreen();
  });

  it("keeps the newest Agenda on home when an older answer arrives after it", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await api.recordConsent(sessionToken, started.value.id);
    let releaseFirst = () => {};
    let answered = 0;
    const firstAnswerLate: typeof api = {
      ...api,
      getAgenda: async (token) => {
        const answer = await api.getAgenda(token);
        answered += 1;
        if (answered === 1) await new Promise<void>((release) => (releaseFirst = release));
        return answer;
      },
    };
    await renderApp({ api: firstAnswerLate, sessionStore });
    await screen.findByRole("button", { name: "Start a meeting now" });
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });

    await fireEvent.press(screen.getByRole("button", { name: "Start a meeting now" }));
    expect(await screen.findByText("1 from Alex")).toBeOnTheScreen();
    await act(async () => releaseFirst());

    expect(screen.getByText("1 from Alex")).toBeOnTheScreen();
    expect(screen.queryByText("0 from Alex")).not.toBeOnTheScreen();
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

  it("can retry when Lovekeep can't be reached", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    api.setUnreachable(true);
    await renderApp({ api, sessionStore });

    expect(
      await screen.findByText("We couldn't reach Lovekeep. Please try again."),
    ).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it.each(SCHEMES)("is alerted in the %s theme, on its ground, when Lovekeep can't be reached", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { colours } = themes[scheme];
      const { api, sessionStore } = await signedInDevice({ withHousehold: true });
      api.setUnreachable(true);
      await renderApp({ api, sessionStore });

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
      expect(alert).toHaveStyle({ color: colours.danger });
      expect(backgroundsAround(alert)).toEqual([colours.dangerTint, colours.ground]);
    }));

  it.each(SCHEMES)("edits the names in the %s theme, each name field on a card", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { api, sessionStore } = await signedInDevice({ withHousehold: true });
      await renderApp({ api, sessionStore });

      await fireEvent.press(await screen.findByRole("button", { name: "Edit names" }));

      expectInkOnGround(scheme, await screen.findByRole("header", { name: "Your names" }));
      expect(backgroundsAround(screen.getByLabelText("Your partner's name"))).toContain(themes[scheme].colours.surface);
    }));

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

  it("stays on the form, keeping what was typed, when Lovekeep can't be reached to save the names", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: "Edit names" }));
    await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Samuel");

    api.setUnreachable(new Set(["updateHousehold"]));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getByLabelText("Your partner's name")).toHaveDisplayValue("Samuel");
  });
});

describe("a partner's data", () => {
  const openYourData = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
  };

  it.each(SCHEMES)("follows the phone into the %s theme, asking to delete on the danger tint", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { api, sessionStore } = await signedInDevice({ withHousehold: true });
      await renderApp({ api, sessionStore });

      await openYourData();
      expectInkOnGround(scheme, await screen.findByRole("header", { name: "Your data" }));
      await fireEvent.press(screen.getByRole("button", { name: "Delete account" }));

      const confirmation = await screen.findByRole("header", { name: "Delete everything?" });
      expect(backgroundsAround(confirmation)[0]).toBe(themes[scheme].colours.dangerTint);
    }));

  it("says inside the confirmation when deleting can't reach Lovekeep", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    api.setUnreachable(new Set(["deleteHousehold"]));
    await confirmDeletingEverything();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    const { dangerTint, ground } = themes.light.colours;
    const noticeOnDangerCard = [dangerTint, dangerTint, ground];
    expect(backgroundsAround(alert).slice(0, noticeOnDangerCard.length)).toEqual(noticeOnDangerCard);
  });

  it("exports as one file handed to the share sheet", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const exportSharer = makeFakeExportSharer();
    await renderApp({ api, sessionStore, exportSharer });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Export our data" }));

    await waitFor(() => expect(exportSharer.shared()).toHaveLength(1));
    const [file] = exportSharer.shared();
    expect(file?.name).toBe("lovekeep-export-2026-11-01.json");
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
    await confirmDeletingEverything();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(exportSharer.leftovers()).toEqual([]);
  });

  it.each([
    ["with a stored session", () => signedInDevice({ withHousehold: true }), "Welcome, Alex & Sam"],
    ["when signed out", async () => ({ api: makeFakeLovekeepApi(), sessionStore: makeFakeSessionStore() }), "Get started"],
  ])("clears an export an earlier run left on the phone when the app starts %s", async (_, device, onScreen) => {
    const exportSharer = makeFakeExportSharer();
    exportSharer.cutOffShares();
    await exportSharer.share({ name: "lovekeep-export-2026-10-31.json", contents: "{}" }, () => true);
    expect(exportSharer.leftovers()).toHaveLength(1);
    const { api, sessionStore } = await device();

    await renderApp({ api, sessionStore, exportSharer });

    expect(await screen.findByText(onScreen)).toBeOnTheScreen();
    expect(exportSharer.leftovers()).toEqual([]);
  });

  it("clears a recording an earlier run left on the phone when the app starts", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const audioRecorder = makeFakeAudioRecorder();
    await audioRecorder.start();
    await audioRecorder.stop();

    await renderApp({ api, sessionStore, audioRecorder });

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("leaves no recording on the phone once deleted", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const audioRecorder = makeFakeAudioRecorder();
    await audioRecorder.start();
    await audioRecorder.stop();
    await renderApp({ api, sessionStore, audioRecorder });
    await openYourData();

    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await confirmDeletingEverything();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  const phoneWithAnId = async () => {
    const phoneIdStore = makeFakePhoneIdStore();
    const thisPhone = makeThisPhone(phoneIdStore, () => "a1000000-0000-4000-8000-000000000001");
    await thisPhone.id();
    return { phoneIdStore, thisPhone };
  };

  it("is deleted after confirming, which signs the phone out and forgets the phone's id", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const { phoneIdStore, thisPhone } = await phoneWithAnId();
    await renderApp({ api, sessionStore, thisPhone });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    expect(await screen.findByText(/can't be undone/)).toBeOnTheScreen();
    await confirmDeletingEverything();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
    expect(await phoneIdStore.load()).toEqual(ok(undefined));
    expect(await api.getHousehold(sessionToken)).toEqual({ ok: false, error: "signed-out" });
  });

  it("offers backing out before deleting everything, and ignores a double tap", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));

    const question = within(await screen.findByTestId("delete-household"));
    expectAnswersInOrder(question, ["Cancel", "Delete everything"]);
    await fireEvent.press(question.getByRole("button", { name: "Delete everything" }));
    expect((await api.getHousehold(sessionToken)).ok).toBe(true);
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

  it("is kept, and the partner told, when deleting can't reach Lovekeep", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const { phoneIdStore, thisPhone } = await phoneWithAnId();
    await renderApp({ api, sessionStore, thisPhone });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    api.setUnreachable(new Set(["deleteHousehold"]));
    await confirmDeletingEverything();

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(await sessionStore.load()).toBe(sessionToken);
    expect(await phoneIdStore.load()).toMatchObject({ value: expect.any(String) });
    api.setUnreachable(false);
    expect((await api.getHousehold(sessionToken)).ok).toBe(true);
  });

  it("is kept, and the partner can sign in again, when Lovekeep doesn't accept the session while deleting", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openYourData();
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    api.endSession(sessionToken);
    await confirmDeletingEverything();

    expect(await screen.findByText(/couldn't delete anything\. Sign in again/)).toBeOnTheScreen();
    expect(await sessionStore.load()).toBe(sessionToken);
    await fireEvent.press(screen.getByRole("button", { name: "Sign in again" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
    await fireEvent.press(screen.getByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });
});

describe("reminders on this phone", () => {
  it("registers the phone with Lovekeep once the Household is ready", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    await waitFor(() => expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]));
  });

  it("waits for the Household before registering", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: false });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("Your name"), "Alex");
    await fireEvent.changeText(screen.getByLabelText("Your partner's name"), "Sam");
    expect(api.devicesOf("alex-apple-token")).toEqual([]);
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    await waitFor(() => expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]));
  });

  it.each(["not-allowed", "unavailable"] as const)(
    "carries on without reminders when push is %s",
    async (refuse) => {
      const { api, sessionStore } = await signedInDevice({ withHousehold: true });
      await renderApp({ api, sessionStore, pushRegistration: makeFakePushRegistration({ refuse }) });

      expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
      expect(api.devicesOf("alex-apple-token")).toEqual([]);
    },
  );

  const heldRegistration = () => {
    let issue = () => {};
    const issued = new Promise<void>((resolve) => {
      issue = resolve;
    });
    return { issue, pushRegistration: makeFakePushRegistration({ issued }) };
  };

  const signOutFromYourData = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));
  };

  const signOutWhileRegistering = async (issue: () => void) => {
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    const signingOut = fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));
    issue();
    await signingOut;
    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  };

  it("waits for a registration in flight, then takes the phone off Lovekeep's reminders when signing out", async () => {
    const { issue, pushRegistration } = heldRegistration();
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore, pushRegistration });

    await signOutWhileRegistering(issue);

    expect(api.devicesOf("alex-apple-token")).toEqual([]);
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("stays signed in when Lovekeep can't be reached to take the phone off its reminders", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await waitFor(() => expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]));
    api.setUnreachable(new Set(["unregisterDeviceToken"]));

    await signOutFromYourData();

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(await sessionStore.load()).toBe(sessionToken);
    expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]);
  });

  it("signs out without asking Lovekeep when the phone has no token", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const pushRegistration = makeFakePushRegistration({ refuse: "unavailable", unavailableAtSignOut: true });
    await renderApp({ api, sessionStore, pushRegistration });
    api.setUnreachable(new Set(["registerDeviceToken", "unregisterDeviceToken"]));

    await signOutFromYourData();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("keeps the phone registered when Lovekeep ended the session, since it can't be asked", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await waitFor(() => expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]));

    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    api.endSession(sessionToken);
    await confirmDeletingEverything();
    api.setUnreachable(new Set(["unregisterDeviceToken"]));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in again" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]);
  });

  it("makes no unregister call after deleting the account", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await waitFor(() => expect(api.devicesOf("alex-apple-token")).toEqual([FAKE_DEVICE_TOKEN]));
    api.setUnreachable(new Set(["unregisterDeviceToken"]));

    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await confirmDeletingEverything();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("gives the phone's reminders to the next person who signs in, after a sign-out during registration", async () => {
    const { issue, pushRegistration } = heldRegistration();
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    api.registerIdentityToken("sam-google-token", "google");
    const samSignsIn = makeFakeSignIn("google", { outcomes: [ok({ identityToken: "sam-google-token", givenName: "Sam" })] });
    await renderApp({ api, sessionStore, pushRegistration, signInWith: { google: samSignsIn } });

    await signOutWhileRegistering(issue);
    await fireEvent.press(screen.getByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Google" }));
    await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Alex");
    await fireEvent.press(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
    await waitFor(() => expect(api.devicesOf("sam-google-token")).toEqual([FAKE_DEVICE_TOKEN]));
    expect(api.devicesOf("alex-apple-token")).toEqual([]);
  });

  it.each([
    ["Lovekeep's answer to registering it was lost", { unavailableAtSignOut: true }],
    ["notifications were turned off after it registered", { refuse: "not-allowed" }],
  ] as const)("takes the phone off even when %s", async (_, push) => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.registerDeviceToken(sessionToken, FAKE_DEVICE_TOKEN);
    api.setUnreachable(new Set(["registerDeviceToken"]));
    await renderApp({ api, sessionStore, pushRegistration: makeFakePushRegistration(push) });

    await signOutFromYourData();

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(api.devicesOf("alex-apple-token")).toEqual([]);
  });
});

describe("signing in with Google", () => {
  const alexSignsInWithGoogle = makeFakeSignIn("google", {
    outcomes: [ok({ identityToken: "alex-google-token", givenName: "Alex" })],
  });
  const appleUnavailable = makeFakeSignIn("apple", { available: false });

  const apiKnowingAlexOnGoogle = () => {
    const api = makeFakeLovekeepApi();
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
      timeZone: "America/New_York",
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

describe("the Meeting Schedule", () => {
  const openSchedule = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.schedule }));
  };

  const everyOtherTuesday = {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
  } as const;

  const withSchedule = async () => {
    const device = await signedInDevice({ withHousehold: true });
    await device.api.setMeetingSchedule(device.sessionToken, everyOtherTuesday);
    return device;
  };

  const withPartnersEmail = async () => {
    const device = await signedInDevice({ withHousehold: true });
    const household = await device.api.getHousehold(device.sessionToken);
    const partner = household.ok ? household.value.members[1] : undefined;
    await device.api.updateHousehold(device.sessionToken, {
      members: [{ id: partner!.id, email: "sam@example.com" }],
    });
    return device;
  };

  it.each(SCHEMES)("follows the phone into the %s theme, listing the Meetings on its surface", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { api, sessionStore } = await withSchedule();
      await renderApp({ api, sessionStore });
      await openSchedule();

      expectInkOnGround(scheme, await screen.findByRole("header", { name: "Meeting schedule" }));
      expect(backgroundsAround(screen.getByText("Tuesday, November 3, 2026 at 7:00 PM"))[0]).toBe(
        themes[scheme].colours.surface,
      );
    }));

  it("is set to every other Tuesday evening, in the Household's time zone, and lists the Meetings", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore, deviceTimeZone: () => "America/Chicago" });

    await openSchedule();
    await fireEvent.press(await screen.findByRole("radio", { name: "Every 2 weeks" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Tuesday" }));
    await fireEvent.press(screen.getByRole("button", { name: "Time" }));
    await pickTimeOnPhone("Time", "19:30");
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText("Every 2 weeks on Tuesday at 7:30 PM")).toBeOnTheScreen();
    expect(screen.getByText("Tuesday, November 3, 2026 at 7:30 PM")).toBeOnTheScreen();
    expect(screen.getByText("Tuesday, November 17, 2026 at 7:30 PM")).toBeOnTheScreen();
    const saved = await api.getMeetingSchedule(sessionToken);
    expect(saved.ok && saved.value.timeZone).toBe("America/New_York");
  });

  it("offers a retry when the schedule can't be loaded, then shows it once Lovekeep answers", async () => {
    const { api, sessionStore } = await withSchedule();
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["getMeetingSchedule"]));

    await openSchedule();
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Save schedule" })).not.toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Every 2 weeks on Tuesday at 7:00 PM")).toBeOnTheScreen();
    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
  });

  const NO_INVITE_SENT = "No calendar invite was sent, because Lovekeep doesn't have an email for either of you.";
  const EMAIL_NOW_ON_FILE =
    "Lovekeep has an email now. To send the calendar invite, tap Change schedule at the top, then Save schedule.";
  const ADD_EMAILS = { name: "Add your emails" };

  const whileWatchingScrolls = async (journey: (scrollTo: jest.SpyInstance) => Promise<void>) => {
    // The test renderer lays nothing out or scrolls, so the call is the only trace.
    const scrollTo = jest.spyOn(ReactNative.ScrollView.prototype, "scrollTo").mockImplementation(() => {});
    try {
      await journey(scrollTo);
    } finally {
      scrollTo.mockRestore();
    }
  };

  type Shown = ReturnType<typeof screen.getByText>;

  const anchorOf = (shown: Shown): Shown => (shown.props.onLayout ? shown : anchorOf(shown.parent!));

  const placeAt = (y: number, message: Shown) =>
    fireEvent(anchorOf(message), "layout", { nativeEvent: { layout: { y } } });

  const startMovingNovember3To = async (day: Date) => {
    await fireEvent.press(await screen.findByRole("button", { name: "Move the meeting on Tuesday, November 3, 2026 at 7:00 PM" }));
    await fireEvent.press(screen.getByRole("button", { name: "New date" }));
    await pickOnPhone("New date", day);
  };

  const moveNovember3To = async (day: Date) => {
    await startMovingNovember3To(day);
    await fireEvent.press(screen.getByRole("button", { name: "Move meeting" }));
  };

  const inReadingOrder = (texts: RegExp) => screen.getAllByText(texts).map((text) => text.props.children);

  it("says at the top that no invite was sent, and leads through the emails to sending it", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore });

    await openSchedule();
    expect(
      await screen.findByText(
        "Pick when you'll meet. Lovekeep doesn't have an email for either of you, so no calendar invites will go out.",
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    await screen.findByText(NO_INVITE_SENT);
    expect(inReadingOrder(/^(Every Sunday at .*|No calendar invite.*|Coming up)$/)).toEqual([
      "Every Sunday at 7:00 PM",
      NO_INVITE_SENT,
      "Coming up",
    ]);
    await fireEvent.press(screen.getByRole("button", ADD_EMAILS));
    await fireEvent.changeText(await screen.findByLabelText("Your email (optional)"), "alex@example.com");
    expect(app.getPathname()).toBe("/household");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText(EMAIL_NOW_ON_FILE)).toBeOnTheScreen();
    expect(app.getPathname()).toBe("/schedule");
    expect(screen.queryByRole("button", ADD_EMAILS)).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Change schedule" }));
    expect(screen.queryByText(EMAIL_NOW_ON_FILE)).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText("Calendar invite sent to you.")).toBeOnTheScreen();
  });

  it("scrolls up to what a save did", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await whileWatchingScrolls(async (scrollTo) => {
      await renderApp({ api, sessionStore });
      await openSchedule();
      await fireEvent.press(await screen.findByRole("button", { name: "Save schedule" }));

      await placeAt(300, await screen.findByText(NO_INVITE_SENT));

      expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
    });
  });

  it("follows a Meeting moved down the list to its new place, once", async () => {
    const { api, sessionStore } = await withSchedule();
    await whileWatchingScrolls(async (scrollTo) => {
      await renderApp({ api, sessionStore });
      await openSchedule();
      await moveNovember3To(new Date("2026-11-20T17:00:00.000Z"));

      const message = await screen.findByText(NO_INVITE_SENT);
      expect(inReadingOrder(/^(\w+, (November (17|20)|December 1), .*|No calendar invite.*)$/)).toEqual([
        "Tuesday, November 17, 2026 at 7:00 PM",
        "Friday, November 20, 2026 at 7:00 PM",
        NO_INVITE_SENT,
        "Tuesday, December 1, 2026 at 7:00 PM",
      ]);
      await placeAt(700, screen.getByText("Tuesday, November 17, 2026 at 7:00 PM"));
      expect(scrollTo).not.toHaveBeenCalled();
      await placeAt(900, message);
      await placeAt(1200, message);
      expect(scrollTo.mock.calls).toEqual([[{ y: 900, animated: true }]]);

      await fireEvent.press(screen.getByRole("button", { name: "Skip the meeting on Tuesday, December 1, 2026 at 7:00 PM" }));
      await screen.findByText("Skipped");
      await placeAt(1100, screen.getByText(NO_INVITE_SENT));
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 1100, animated: true });
    });
  });

  it("scrolls to a skip that can't reach Lovekeep", async () => {
    const { api, sessionStore } = await withSchedule();
    api.setUnreachable(new Set(["changeOccurrence"]));
    await whileWatchingScrolls(async (scrollTo) => {
      await renderApp({ api, sessionStore });
      await openSchedule();
      await fireEvent.press(
        await screen.findByRole("button", { name: "Skip the meeting on Tuesday, November 17, 2026 at 7:00 PM" }),
      );

      await placeAt(700, await screen.findByText("We couldn't reach Lovekeep. Please try again."));

      expect(scrollTo.mock.calls).toEqual([[{ y: 700, animated: true }]]);
    });
  });

  it("promises an invite to the partner alone when only their email is on file, then says it went out", async () => {
    const { api, sessionStore } = await withPartnersEmail();
    await renderApp({ api, sessionStore });

    await openSchedule();
    expect(await screen.findByText(/Sam will get a calendar invite.* Lovekeep doesn't have an email for you/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText("Calendar invite sent to Sam.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", ADD_EMAILS)).not.toBeOnTheScreen();
  });

  it("is told when the invites may not have arrived", async () => {
    const { api, sessionStore } = await withPartnersEmail();
    api.reportInvitesAs("not-sent");
    await renderApp({ api, sessionStore });

    await openSchedule();
    await fireEvent.press(await screen.findByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText(/something went wrong sending the calendar invites/)).toBeOnTheScreen();
  });

  it("is told under the form when a save can't reach Lovekeep, until the form is closed", async () => {
    const { api, sessionStore } = await withSchedule();
    await renderApp({ api, sessionStore });
    await openSchedule();
    await fireEvent.press(await screen.findByRole("button", { name: "Change schedule" }));

    api.setUnreachable(new Set(["setMeetingSchedule"]));
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));
    await screen.findByText("We couldn't reach Lovekeep. Please try again.");
    expect(inReadingOrder(/^(Save schedule|Cancel|We couldn't reach Lovekeep.*)$/)).toEqual([
      "Save schedule",
      "Cancel",
      "We couldn't reach Lovekeep. Please try again.",
    ]);
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText("Every 2 weeks on Tuesday at 7:00 PM")).toBeOnTheScreen();
    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
  });

  it("is told the calendar invites are already up to date when saving with nothing changed", async () => {
    const { api, sessionToken, sessionStore } = await withPartnersEmail();
    await api.setMeetingSchedule(sessionToken, everyOtherTuesday);
    await renderApp({ api, sessionStore });

    await openSchedule();
    await fireEvent.press(await screen.findByRole("button", { name: "Change schedule" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText("Calendar invites are already up to date.")).toBeOnTheScreen();
  });

  it("is told when the invites weren't updated because the day's limit is reached", async () => {
    const { api, sessionToken, sessionStore } = await withPartnersEmail();
    api.reportInvitesAs("over-budget");
    await renderApp({ api, sessionStore });

    await openSchedule();
    await fireEvent.press(await screen.findByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText(/calendar invites weren't updated/)).toBeOnTheScreen();
    expect((await api.getMeetingSchedule(sessionToken)).ok).toBe(true);
  });

  it("changes to the last Friday of every month", async () => {
    const { api, sessionToken, sessionStore } = await withSchedule();
    await renderApp({ api, sessionStore });

    await openSchedule();
    await fireEvent.press(await screen.findByRole("button", { name: "Change schedule" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Once a month" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Last" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Friday" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save schedule" }));

    expect(await screen.findByText("The last Friday of every month at 7:00 PM")).toBeOnTheScreen();
    const saved = await api.getMeetingSchedule(sessionToken);
    expect(saved.ok && saved.value.cadence).toEqual({ kind: "monthly", week: "last", weekday: "friday" });
  });

  it("skips one week, then puts it back", async () => {
    const { api, sessionToken, sessionStore } = await withSchedule();
    await renderApp({ api, sessionStore });

    await openSchedule();
    await fireEvent.press(
      await screen.findByRole("button", { name: "Skip the meeting on Tuesday, November 17, 2026 at 7:00 PM" }),
    );

    expect(await screen.findByText("Skipped")).toBeOnTheScreen();
    expect(inReadingOrder(/^(Tuesday, (November 17|December 1), .*|No calendar invite.*)$/)).toEqual([
      "Tuesday, November 17, 2026 at 7:00 PM",
      NO_INVITE_SENT,
      "Tuesday, December 1, 2026 at 7:00 PM",
    ]);
    const skipped = await api.getMeetingSchedule(sessionToken);
    expect(skipped.ok && skipped.value.upcoming[1]?.status).toBe("skipped");
    expect(skipped.ok && skipped.value.cadence).toEqual(everyOtherTuesday.cadence);

    await fireEvent.press(screen.getByRole("button", { name: "Put back the meeting on Tuesday, November 17, 2026 at 7:00 PM" }));

    await waitFor(() => expect(screen.queryByText("Skipped")).not.toBeOnTheScreen());
  });

  it("moves one week to another day and time", async () => {
    const { api, sessionStore } = await withSchedule();
    await renderApp({ api, sessionStore });

    await openSchedule();
    await startMovingNovember3To(new Date("2026-11-04T17:00:00.000Z"));
    await fireEvent.press(screen.getByRole("button", { name: "New time" }));
    await pickTimeOnPhone("New time", "18:00");
    await fireEvent.press(screen.getByRole("button", { name: "Move meeting" }));

    expect(await screen.findByText("Wednesday, November 4, 2026 at 6:00 PM")).toBeOnTheScreen();
    expect(screen.getByText("Moved")).toBeOnTheScreen();
  });

  it("is told when a Meeting can't move into the past, leaving the open form where it is", async () => {
    const { api, sessionStore } = await withSchedule();
    await whileWatchingScrolls(async (scrollTo) => {
      await renderApp({ api, sessionStore });
      await openSchedule();
      await moveNovember3To(new Date("2026-10-30T16:00:00.000Z"));

      await placeAt(400, await screen.findByText("Pick a time that hasn't passed yet."));

      expect(screen.getByRole("button", { name: "Move meeting" })).toBeOnTheScreen();
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });
});

describe("Home's next step", () => {
  const START = { name: "Start a meeting now" };
  const A_DAY_MS = 24 * 60 * 60 * 1000;
  const PICK_WHEN = { name: "Pick when you'll meet" };
  const ADD = { name: "Add" };

  const onASaturdayWithMeetingsOn = async (weekday: "saturday" | "sunday") => {
    const device = await signedInDevice({ withHousehold: true, now: () => phoneClock.now() });
    const cadence = { kind: "every-n-weeks", interval: 1, weekday } as const;
    const saved = await device.api.setMeetingSchedule(device.sessionToken, { cadence, time: "19:00" });
    if (!saved.ok) throw new Error(saved.error);
    return { ...device, upcoming: saved.value.schedule.upcoming };
  };

  const isPrimary = (button: ReturnType<typeof screen.getByRole>) =>
    ReactNative.StyleSheet.flatten(button.props.style)?.backgroundColor === themes.light.colours.primary;

  const expectPrimaryButtons = (...names: readonly string[]) =>
    expect(screen.getAllByRole("button").filter(isPrimary).map((button) => button.props.accessibilityLabel)).toEqual(names);

  const expectOnlyPrimary = (primary: { readonly name: string }, others: readonly { readonly name: string }[]) => {
    expectPrimaryButtons(primary.name);
    for (const other of others) {
      expect(screen.getByRole("button", other)).toHaveStyle({ backgroundColor: themes.light.colours.fill });
    }
  };

  it("is picking when to meet while there is no Meeting Schedule, until one is saved", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true, now: () => phoneClock.now() });
    await renderApp({ api, sessionStore });

    const pickWhen = await screen.findByRole("button", PICK_WHEN);
    expectOnlyPrimary(PICK_WHEN, [START, ADD]);
    expect(screen.queryByText(/^0 from/)).not.toBeOnTheScreen();
    await fireEvent.press(pickWhen);
    await fireEvent.press(await screen.findByRole("button", { name: "Save schedule" }));
    await screen.findByText(/^No calendar invite was sent/);
    await act(() => router.back());

    expect(await screen.findByText(/^Next meeting/)).toBeOnTheScreen();
    expect(screen.queryByRole("button", PICK_WHEN)).not.toBeOnTheScreen();
  });

  it("is adding a Topic the day before a scheduled Meeting, and one can still be started", async () => {
    await renderApp(await onASaturdayWithMeetingsOn("sunday"));

    expect(await screen.findByText("Next meeting · tomorrow")).toBeOnTheScreen();
    expect(screen.getByText("0 from Alex")).toBeOnTheScreen();
    expect(screen.queryByRole("button", PICK_WHEN)).not.toBeOnTheScreen();
    expectOnlyPrimary(ADD, [START]);
    await fireEvent.press(screen.getByRole("button", START));

    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
  });

  it("is starting the Meeting on its day", async () => {
    await renderApp(await onASaturdayWithMeetingsOn("saturday"));

    expect(await screen.findByText("Next meeting · today")).toBeOnTheScreen();
    expectOnlyPrimary(START, [ADD]);
  });

  it("becomes starting the Meeting when Lovekeep is brought back on its day, though Lovekeep can't be reached", async () => {
    const device = await onASaturdayWithMeetingsOn("sunday");
    const appForeground = makeFakeAppForeground();
    await renderApp({ ...device, appForeground });
    await screen.findByText("Next meeting · tomorrow");
    expectOnlyPrimary(ADD, [START]);

    phoneClock.advance(A_DAY_MS);
    device.api.setUnreachable(true);
    await act(async () => appForeground.returnToLovekeep());

    expect(screen.getByText("Next meeting · today")).toBeOnTheScreen();
    expectOnlyPrimary(START, [ADD]);
  });

  it("follows the next Meeting when Lovekeep is brought back the day after one", async () => {
    const device = await onASaturdayWithMeetingsOn("saturday");
    const appForeground = makeFakeAppForeground();
    await renderApp({ ...device, appForeground });
    await screen.findByText("Next meeting · today");

    phoneClock.advance(A_DAY_MS);
    await act(async () => appForeground.returnToLovekeep());

    expect(await screen.findByText("Next meeting · in 6 days")).toBeOnTheScreen();
    expectOnlyPrimary(ADD, [START]);
  });

  it("isn't named once the Meeting it knew of is over and Lovekeep can't be reached", async () => {
    const device = await onASaturdayWithMeetingsOn("sunday");
    const appForeground = makeFakeAppForeground();
    await renderApp({ ...device, appForeground });
    await screen.findByText("Next meeting · tomorrow");

    phoneClock.advance(3 * A_DAY_MS);
    device.api.setUnreachable(true);
    await act(async () => appForeground.returnToLovekeep());

    expect(screen.queryByText(/^Next meeting/)).not.toBeOnTheScreen();
    expect(screen.getByRole("button", START)).toBeEnabled();
    expectPrimaryButtons();
  });

  it("isn't named while the Agenda can't be loaded, even on the Meeting's day", async () => {
    const device = await onASaturdayWithMeetingsOn("saturday");
    device.api.setUnreachable(new Set(["getAgenda"]));
    await renderApp(device);

    expect(await screen.findByRole("button", START)).toBeEnabled();
    expect(screen.getByRole("button", ADD)).toBeEnabled();
    expectPrimaryButtons();
    await fireEvent.changeText(screen.getByLabelText("New topic"), "Daycare costs");
    await fireEvent.press(screen.getByRole("button", ADD));
    expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", START));
    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
  });

  it("is recording once everyone has agreed", async () => {
    const device = await onASaturdayWithMeetingsOn("saturday");
    const started = await device.api.startMeeting(device.sessionToken);
    if (!started.ok) throw new Error(started.error);
    await device.api.recordConsent(device.sessionToken, started.value.id);
    await renderApp(device);

    await screen.findByRole("button", { name: "Record the meeting" });
    expectOnlyPrimary({ name: "Record the meeting" }, [ADD]);
  });

  it("is adding a Topic on the usual day once that Meeting is skipped", async () => {
    const device = await onASaturdayWithMeetingsOn("saturday");
    const [today] = device.upcoming;
    if (!today) throw new Error("A Meeting is scheduled today");
    await device.api.changeOccurrence(device.sessionToken, today.occurrence, { kind: "skip" });
    await renderApp(device);

    expect(await screen.findByText("Next meeting · in 7 days")).toBeOnTheScreen();
    expectOnlyPrimary(ADD, [START]);
  });

  it("is agreeing to recording once a Meeting is under way, with no other Meeting to start or schedule", async () => {
    const device = await onASaturdayWithMeetingsOn("saturday");
    await device.api.startMeeting(device.sessionToken);
    await renderApp(device);

    await screen.findByRole("button", { name: "Agree to recording" });
    expectOnlyPrimary({ name: "Agree to recording" }, [ADD]);
    expect(screen.queryByRole("button", START)).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", PICK_WHEN)).not.toBeOnTheScreen();
  });
});

describe("an unscheduled Meeting", () => {
  it("starts from home, with no schedule needed, and asks for Consent", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Start a meeting now" }));

    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
    expect(api.meetingInProgress("alex-apple-token")).toMatchObject({ status: "in-progress", consent: null });
  });

  it("says the Meeting has started when its Consent is already recorded", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await api.recordConsent(sessionToken, started.value.id);
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("Your meeting has started.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start a meeting now" })).not.toBeOnTheScreen();
  });
});

describe("Consent", () => {
  const startFromHome = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Start a meeting now" }));
    await screen.findByText("Are you both OK recording?");
  };
  const confirmBoth = async () => {
    await fireEvent.press(screen.getByRole("checkbox", { name: "Alex is OK recording this meeting" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Sam is OK recording this meeting" }));
  };

  it("follows the phone into the dark theme, its title in ink on the dark ground", () =>
    inThePhonesTheme("dark", async () => {
      const { api, sessionStore } = await signedInDevice({ withHousehold: true });
      await renderApp({ api, sessionStore });
      await startFromHome();

      expectInkOnGround("dark", screen.getByRole("header", { name: "Are you both OK recording?" }));
    }));

  it("names both Members and is recorded only once each of them confirms", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    const recordConsent = screen.getByRole("button", { name: "We're OK recording" });

    expect(recordConsent).toBeDisabled();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Alex is OK recording this meeting" }));
    expect(recordConsent).toBeDisabled();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Sam is OK recording this meeting" }));
    await fireEvent.press(recordConsent);

    expect(await screen.findByText("Consent recorded. Recording happens on Alex's phone.")).toBeOnTheScreen();
    const household = await api.getHousehold(sessionToken);
    const alex = household.ok ? household.value.members.find((member) => member.you) : undefined;
    expect(api.meetingInProgress("alex-apple-token")?.consent).toMatchObject({ recordingMemberId: alex?.id });
  });

  it("goes back home once Consent is recorded", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    await confirmBoth();
    await fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));
    await screen.findByText("Consent recorded. Recording happens on Alex's phone.");

    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));

    expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
  });

  it("offers Consent again after backing out of it", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();

    await act(() => router.back());

    expect(
      await screen.findByText("Your meeting has started. Lovekeep records only once you've both agreed."),
    ).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start a meeting now" })).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Agree to recording" }));
    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
  });

  it("asks for Consent when joining a Meeting started without it", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Agree to recording" }));

    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
    expect(api.meetingInProgress("alex-apple-token")).toMatchObject({ id: started.value.id, consent: null });
  });

  it("says the Meeting is already over when it was uploaded meanwhile, and goes back home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    await confirmBoth();
    const meeting = api.meetingInProgress("alex-apple-token");
    if (!meeting) throw new Error("The Meeting started");
    api.uploadMeeting("alex-apple-token", meeting.id);

    await fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));

    expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));
    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  });

  it("can't be changed or sent again while it's being recorded", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    await confirmBoth();
    const release = api.holdReplies("recordConsent");

    const pressed = fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));

    await new Promise((settled) => realSetImmediate(settled));

    expect(screen.getByRole("button", { name: "We're OK recording" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Alex is OK recording this meeting" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Sam is OK recording this meeting" })).toBeDisabled();
    release();
    await pressed;
    expect(await screen.findByText("Consent recorded. Recording happens on Alex's phone.")).toBeOnTheScreen();
  });

  it("can be taken back before it's recorded", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    await confirmBoth();

    await fireEvent.press(screen.getByRole("checkbox", { name: "Sam is OK recording this meeting" }));

    expect(screen.getByRole("button", { name: "We're OK recording" })).toBeDisabled();
  });

  it("stays unrecorded when Lovekeep can't be reached, and is recorded on a retry", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await startFromHome();
    await confirmBoth();
    api.setUnreachable(new Set(["recordConsent"]));

    await fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(api.meetingInProgress("alex-apple-token")?.consent).toBeNull();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));
    expect(await screen.findByText("Consent recorded. Recording happens on Alex's phone.")).toBeOnTheScreen();
  });
});

describe("recording a Meeting", () => {
  const anotherMeeting = "11111111-2222-4333-8444-555555555555";

  afterEach(() => {
    jest.useRealTimers();
  });

  const consentedFromHome = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: "Start a meeting now" }));
    await fireEvent.press(await screen.findByRole("checkbox", { name: "Alex is OK recording this meeting" }));
    await fireEvent.press(screen.getByRole("checkbox", { name: "Sam is OK recording this meeting" }));
    await fireEvent.press(screen.getByRole("button", { name: "We're OK recording" }));
    await screen.findByText("Consent recorded. Recording happens on Alex's phone.");
  };

  const anotherMeetingId = MeetingId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f70");

  const recordingSetUp = async () => {
    const device = await signedInDevice({ withHousehold: true });
    const audioRecorder = makeFakeAudioRecorder();
    const recordingUploader = makeFakeRecordingUploader(device.api.receiveUpload);
    return { ...device, audioRecorder, recordingUploader };
  };

  const recordingFromHome = async () => {
    const { api, sessionToken, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    const app = await renderApp({ api, sessionStore, audioRecorder, recordingUploader });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop and upload" });
    return { app, api, sessionToken, audioRecorder, meeting: api.meetingInProgress("alex-apple-token") };
  };

  const recordingWithStorage = async (storage: "reachable" | "unreachable") => {
    const { api, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    const app = await renderApp({ api, sessionStore, audioRecorder, recordingUploader });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    recordingUploader.setReachable(storage === "reachable");
    return { app, api, audioRecorder, recordingUploader };
  };

  it("records with the Agenda and the elapsed time on screen, and uploads on Stop", async () => {
    const { api, sessionToken, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader });
    await consentedFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByText("Recording")).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(true);
    expect(screen.getByLabelText("Recording for 00:00")).toBeOnTheScreen();
    expect(await screen.findByRole("header", { name: "This meeting's agenda" })).toBeOnTheScreen();
    expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
    const meeting = api.meetingInProgress("alex-apple-token");
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
    expect(stored?.ok && stored.value.status).toBe("uploaded");
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
  });

  it("brings up your Private Topics on the recorder's Agenda once everyone has agreed", async () => {
    const { api, sessionToken, sessionStore, audioRecorder } = await recordingSetUp();
    await api.addTopic(sessionToken, { text: "Feeling stretched at work", private: true });
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByText("Feeling stretched at work")).toBeOnTheScreen();
  });

  it("records on the dark ink screen, marking each Topic on the Agenda with its author", async () => {
    const { api, sessionToken, sessionStore, audioRecorder } = await recordingSetUp();
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByRole("image", { name: "Alex" })).toBeOnTheScreen();
    expect(screen.getByText("Your meeting is under way.")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "New topics" })).toBeOnTheScreen();
    expect(backgroundsAround(screen.getByText("Plan a weekend away")).slice(0, 3)).toEqual([
      themes.dark.colours.surface,
      themes.dark.colours.fill,
      themes.dark.colours.ground,
    ]);
    expect(backgroundsAround(screen.getByRole("button", { name: "Stop and upload" }))).toContain(
      themes.dark.colours.ground,
    );
  });

  it("moves the elapsed time on while recording", async () => {
    jest.useFakeTimers();
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    let now = new Date("2026-11-21T15:00:00.000Z");
    await renderApp({ api, sessionStore, audioRecorder, clock: { now: () => now } });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByLabelText("Recording for 00:00");

    now = new Date(now.getTime() + 65_000);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(screen.getByLabelText("Recording for 01:05")).toBeOnTheScreen();
  });

  const levelMeter = () => screen.queryByTestId("level-meter", { includeHiddenElements: true });

  const recordingFor = async (audioRecorder: FakeAudioRecorder, milliseconds: number) => {
    jest.useFakeTimers();
    const { api, sessionStore } = await recordingSetUp();
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop and upload" });
    await act(async () => {
      jest.advanceTimersByTime(milliseconds);
    });
  };

  it("shows when the phone has paused the recording, holding the time recorded, and carries on once it's back", async () => {
    jest.useFakeTimers();
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    let now = new Date("2026-11-21T15:00:00.000Z");
    const later = (milliseconds: number) => (now = new Date(now.getTime() + milliseconds));
    const tick = () =>
      act(async () => {
        jest.advanceTimersByTime(1000);
      });
    await renderApp({ api, sessionStore, audioRecorder, clock: { now: () => now } });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByLabelText("Recording for 00:00");

    later(10_000);
    audioRecorder.systemTakesMicrophone();
    await tick();
    later(60_000);
    await tick();

    expect(screen.getByText("Paused")).toBeOnTheScreen();
    expect(screen.getByText(/Your phone paused the recording/)).toBeOnTheScreen();
    expect(screen.getByLabelText("Paused at 00:10")).toBeOnTheScreen();
    audioRecorder.systemGivesMicrophoneBack();
    await tick();
    later(5_000);
    await tick();
    expect(screen.getByText("Recording")).toBeOnTheScreen();
    expect(screen.getByLabelText("Recording for 00:15")).toBeOnTheScreen();
  });

  it("stops and uploads by itself once the recording reaches three hours, the longest Meeting", async () => {
    jest.useFakeTimers();
    const { api, sessionToken, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    let now = new Date("2026-11-21T15:00:00.000Z");
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader, clock: { now: () => now } });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByLabelText("Recording for 00:00");
    const meeting = api.meetingInProgress("alex-apple-token");

    now = new Date("2026-11-21T18:00:00.000Z");
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(false);
    const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
    expect(stored?.ok && stored.value.status).toBe("uploaded");
  });

  it("pauses and resumes, holding the elapsed time while paused, and uploads one recording on Stop", async () => {
    jest.useFakeTimers();
    const { api, sessionToken, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    let now = new Date("2026-11-21T15:00:00.000Z");
    const later = (milliseconds: number) => (now = new Date(now.getTime() + milliseconds));
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader, clock: { now: () => now } });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    const meeting = api.meetingInProgress("alex-apple-token");

    later(10_000);
    await fireEvent.press(await screen.findByRole("button", { name: "Pause" }));
    later(60_000);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(screen.getByText("Paused")).toBeOnTheScreen();
    expect(screen.getByLabelText("Paused at 00:10")).toBeOnTheScreen();
    expect(audioRecorder.capturing()).toBe(false);
    expect(screen.queryByText(/Your phone paused the recording/)).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Resume" }));
    later(5_000);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByLabelText("Recording for 00:15")).toBeOnTheScreen();
    expect(audioRecorder.capturing()).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
    expect(stored?.ok && stored.value.status).toBe("uploaded");
  });

  it("resumes a recording the phone paused when asked", async () => {
    jest.useFakeTimers();
    const { audioRecorder } = await recordingFromHome();
    audioRecorder.systemTakesMicrophone();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    await fireEvent.press(await screen.findByRole("button", { name: "Resume" }));

    expect(screen.getByText("Recording")).toBeOnTheScreen();
    expect(audioRecorder.capturing()).toBe(true);
  });

  it("discards a recording before upload once you confirm, leaving nothing on the phone or with Lovekeep", async () => {
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    const sentToStorage: number[] = [];
    const recordingUploader = makeFakeRecordingUploader((slot, sizeBytes) => {
      sentToStorage.push(sizeBytes);
      return api.receiveUpload(slot, sizeBytes);
    });
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    await fireEvent.press(await screen.findByRole("button", { name: "Discard the recording" }));
    expect(
      screen.getByText("Discard this recording? That ends the meeting for both of you, and you can't get the recording back."),
    ).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(true);
    aSecondPasses();
    void fireEvent.press(screen.getByRole("button", { name: "Discard it" }));
    await new Promise((settled) => realSetImmediate(settled));

    expect(await screen.findByText("The recording is gone, and this meeting is over. Start a new one from home.")).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(false);
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
    expect(sentToStorage).toEqual([]);
    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
  });

  it("ends the Meeting on a confirmed Discard, even when the three-hour stop comes due meanwhile", async () => {
    jest.useFakeTimers();
    const { api, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    let now = new Date("2026-11-21T15:00:00.000Z");
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader, clock: { now: () => now } });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Discard the recording" }));
    const release = audioRecorder.holdStop();

    now = new Date("2026-11-21T15:00:01.000Z");
    const discarding = fireEvent.press(screen.getByRole("button", { name: "Discard it" }));
    await new Promise((settled) => realSetImmediate(settled));
    now = new Date("2026-11-21T18:00:00.000Z");
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await act(() => new Promise((settled) => realSetImmediate(settled)));
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
    release();
    await discarding;

    expect(await screen.findByText("The recording is gone, and this meeting is over. Start a new one from home.")).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
  });

  it("offers to keep recording before discarding, and ignores a double tap", async () => {
    const { audioRecorder } = await recordingFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Discard the recording" }));

    const question = within(screen.getByTestId("discard-while-recording"));
    expectAnswersInOrder(question, ["Keep recording", "Discard it"], "dark");
    await fireEvent.press(question.getByRole("button", { name: "Discard it" }));
    expect(audioRecorder.isRecording()).toBe(true);
    expect(question.getByRole("button", { name: "Discard it" })).toBeOnTheScreen();
  });

  it("closes the edge swipe while it would discard the recording unasked", async () => {
    const swipeEnabled = () =>
      ancestorsOf(screen.getByRole("header", { name: "Record your meeting" })).find(
        ({ props }) => props.gestureEnabled !== undefined,
      )?.props.gestureEnabled;
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    expect(swipeEnabled()).toBe(true);

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop and upload" });

    expect(swipeEnabled()).toBe(false);
  });

  it("keeps recording when the discard is called off, and uploads on Stop", async () => {
    const { audioRecorder } = await recordingFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Discard the recording" }));

    await fireEvent.press(screen.getByRole("button", { name: "Keep recording" }));

    expect(audioRecorder.isRecording()).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it("stops and removes the recording when leaving while asked to confirm a discard", async () => {
    const { audioRecorder } = await recordingFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Discard the recording" }));

    await act(() => router.back());

    await waitFor(() => expect(audioRecorder.isRecording()).toBe(false));
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("stops and removes a paused recording when leaving the screen", async () => {
    const { audioRecorder } = await recordingFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Pause" }));
    await screen.findByText("Paused");

    await act(() => router.back());

    await waitFor(() => expect(audioRecorder.isRecording()).toBe(false));
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("uploads what was recorded when stopped while the phone has paused the recording", async () => {
    jest.useFakeTimers();
    const { api, sessionToken, audioRecorder, meeting } = await recordingFromHome();
    audioRecorder.systemTakesMicrophone();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await screen.findByText("Paused");

    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
    expect(stored?.ok && stored.value.status).toBe("uploaded");
  });

  it("shows the level the recorder meters while recording", async () => {
    const audioRecorder = makeFakeAudioRecorder();
    audioRecorder.meterAt(-12);

    await recordingFor(audioRecorder, 1000);

    expect(levelMeter()).toBeOnTheScreen();
  });

  it("draws the level in the Recording Member's colour on the dark screen", async () => {
    const audioRecorder = makeFakeAudioRecorder();
    audioRecorder.meterAt(-12);

    await recordingFor(audioRecorder, 1000);

    const bars = levelMeter()?.children ?? [];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar).toHaveStyle({ backgroundColor: themes.dark.member.coral.solid });
    }
  });

  it("shows no level meter when the recorder meters nothing", async () => {
    await recordingFor(makeFakeAudioRecorder(), 1000);

    expect(levelMeter()).not.toBeOnTheScreen();
  });

  it("can't start recording a Meeting without Consent, and offers Consent instead", async () => {
    const { api, sessionToken, sessionStore, audioRecorder } = await recordingSetUp();
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await renderApp({ api, sessionStore, audioRecorder });
    await screen.findByRole("button", { name: "Agree to recording" });

    await act(() => router.push({ pathname: "/record", params: { meeting: started.value.id } }));

    expect(await screen.findByText("Lovekeep records only once you've both agreed.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Agree to recording" }));
    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(false);
  });

  const recorderOpenedOn = async (prepare: (device: Awaited<ReturnType<typeof recordingSetUp>>) => void) => {
    const device = await recordingSetUp();
    const started = await device.api.startMeeting(device.sessionToken);
    if (!started.ok) throw new Error(started.error);
    await renderApp({ api: device.api, sessionStore: device.sessionStore, audioRecorder: device.audioRecorder });
    await screen.findByRole("button", { name: "Agree to recording" });
    prepare(device);
    await act(() => router.push({ pathname: "/record", params: { meeting: started.value.id } }));
    return device;
  };

  it("offers the way home while the Meeting is still loading", async () => {
    await recorderOpenedOn(({ api }) => {
      api.getMeeting = () => new Promise(() => {});
    });

    expect(await screen.findByRole("button", { name: "Back to home" })).toBeOnTheScreen();
  });

  it("offers the way home when a link names no Meeting", async () => {
    const { api, sessionStore } = await recordingSetUp();
    const app = await renderApp({ api, sessionStore, openedAt: "/record" });
    await screen.findByText("This meeting can't be found. Start it again from home.");

    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));

    expect(app.getPathname()).toBe("/");
  });

  it("offers no unasked way out while recording, only discarding, which asks first", async () => {
    await recordingFromHome();

    expect(screen.queryByRole("button", { name: /^Back/ })).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Discard the recording" })).toBeOnTheScreen();
  });

  it("offers a retry when the Meeting can't be loaded, then asks for Consent once Lovekeep answers", async () => {
    const { api } = await recorderOpenedOn(({ api }) => api.setUnreachable(new Set(["getMeeting"])));

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Lovekeep records only once you've both agreed.")).toBeOnTheScreen();
  });

  it("says the Meeting is already uploaded when the recorder opens on one", async () => {
    await recorderOpenedOn(({ api }) => {
      const meeting = api.meetingInProgress("alex-apple-token");
      if (meeting) api.uploadMeeting("alex-apple-token", meeting.id);
    });

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Back to home" })).toBeOnTheScreen();
  });

  it("shows home the Meeting as started once Consent is recorded, then as uploaded", async () => {
    const { api, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader });
    await consentedFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));

    expect(await screen.findByText("Your meeting has started.")).toBeOnTheScreen();
    expect(screen.queryByText(/Lovekeep records only once you've both agreed/)).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Record the meeting" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Start recording" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.");
    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));
    expect(await screen.findByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Record the meeting" })).not.toBeOnTheScreen();
  });

  it("stays on the recorder when a push is tapped while recording, and doesn't follow it after", async () => {
    const { api, sessionStore, audioRecorder, recordingUploader } = await recordingSetUp();
    const taps = makeFakeNotificationTaps();
    await renderApp({ api, sessionStore, audioRecorder, recordingUploader, useLastNotificationTap: taps.useLastTap });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await screen.findByRole("button", { name: "Stop and upload" });

    await act(() => taps.tap({ opens: { kind: "summary", meetingId: anotherMeetingId } }));
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "What you talked about" })).not.toBeOnTheScreen();
  });

  it("tells a sixth Meeting in a day on home, before Consent or anything is recorded", async () => {
    const { api, sessionToken, sessionStore, audioRecorder } = await recordingSetUp();
    for (let held = 0; held < MAX_MEETINGS_PER_DAY; held += 1) {
      const meeting = await api.startMeeting(sessionToken);
      if (!meeting.ok) throw new Error(meeting.error);
      await api.recordConsent(sessionToken, meeting.value.id);
      const slot = await api.requestUploadSlot(sessionToken, meeting.value.id);
      if (!slot.ok) throw new Error(slot.error);
      api.receiveUpload(slot.value, 48_000);
      await api.confirmUpload(sessionToken, meeting.value.id);
    }
    await renderApp({ api, sessionStore, audioRecorder });

    await fireEvent.press(await screen.findByRole("button", { name: "Start a meeting now" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Lovekeep takes up to 5 meetings a day, so this one can't start. Try again tomorrow.",
    );
    expect(screen.queryByText("Are you both OK recording?")).not.toBeOnTheScreen();
    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("says when the microphone is refused, and records nothing", async () => {
    const { api, sessionStore } = await recordingSetUp();
    const audioRecorder = makeFakeAudioRecorder({ refuse: "microphone-denied" });
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/can't use the microphone/);
    expect(screen.getByRole("button", { name: "Start recording" })).toBeOnTheScreen();
  });

  const heldRecordingAsked = async (asking: "Discard the recording" | "Back to home") => {
    const device = await recordingWithStorage("unreachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    await fireEvent.press(await screen.findByRole("button", { name: asking }));
    const question = within(await screen.findByTestId("discard-held-recording"));
    return { ...device, question };
  };

  it("discards a recording it couldn't upload once you confirm, leaving nothing on the phone", async () => {
    const { audioRecorder, question } = await heldRecordingAsked("Discard the recording");
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);

    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Discard it" }));

    expect(await screen.findByText("The recording is gone, and this meeting is over. Start a new one from home.")).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("says that leaving discards a recording it still holds, and goes home without it once you confirm", async () => {
    const { app, audioRecorder } = await recordingWithStorage("unreachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    expect(await screen.findByText("Leaving this screen discards the recording and ends the meeting.")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));
    expect(screen.getByText(/^Go home and discard this recording\?/)).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    aSecondPasses();
    await fireEvent.press(screen.getByRole("button", { name: "Discard it" }));

    await waitFor(() => expect(audioRecorder.recordingsOnDevice()).toEqual([]));
    expect(app.getPathname()).toBe("/");
  });

  it.each([
    ["Discard the recording", "Discard this recording? That ends the meeting for both of you, and you can't get the recording back."],
    ["Back to home", "Go home and discard this recording? That ends the meeting for both of you, and you can't get the recording back."],
  ] as const)("asks after %s only what holds even if Lovekeep already has the audio", async (asking, text) => {
    const { question } = await heldRecordingAsked(asking);

    expect(question.getByText(text)).toBeOnTheScreen();
  });

  it.each(["Discard the recording", "Back to home"] as const)(
    "offers to keep a recording it couldn't upload first after %s, and can still upload it",
    async (asking) => {
      const { audioRecorder, recordingUploader, question } = await heldRecordingAsked(asking);
      expectAnswersInOrder(question, ["Keep it", "Discard it"], "dark");
      await fireEvent.press(question.getByRole("button", { name: "Discard it" }));
      expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);

      await fireEvent.press(question.getByRole("button", { name: "Keep it" }));
      recordingUploader.setReachable(true);
      await fireEvent.press(await screen.findByRole("button", { name: "Try the upload again" }));

      expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    },
  );

  it("stops and removes the recording when leaving the screen mid-recording", async () => {
    const { audioRecorder } = await recordingFromHome();

    await act(() => router.back());

    await waitFor(() => expect(audioRecorder.isRecording()).toBe(false));
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps recording the same Meeting when the recorder is sent to another one, and uploads it on Stop", async () => {
    const { api, sessionToken, audioRecorder, meeting } = await recordingFromHome();

    await act(() => router.navigate({ pathname: "/record", params: { meeting: anotherMeeting } }));
    await act(() => router.navigate({ pathname: "/record" }));

    expect(screen.getByRole("button", { name: "Stop and upload" })).toBeOnTheScreen();
    expect(screen.queryByText("This meeting can't be found. Start it again from home.")).not.toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
    expect(stored?.ok && stored.value.status).toBe("uploaded");
  });

  it("stops and removes the recording when leaving after the recorder was sent to another Meeting", async () => {
    const { audioRecorder } = await recordingFromHome();
    await act(() => router.navigate({ pathname: "/record", params: { meeting: anotherMeeting } }));

    await act(() => router.back());

    await waitFor(() => expect(audioRecorder.isRecording()).toBe(false));
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("never opens the microphone when the screen goes while the recording is starting", async () => {
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    const release = audioRecorder.holdStart();
    const starting = fireEvent.press(screen.getByRole("button", { name: "Start recording" }));
    await new Promise((settled) => realSetImmediate(settled));

    await act(() => router.back());
    release();
    await starting;
    await new Promise((settled) => realSetImmediate(settled));

    expect(audioRecorder.isRecording()).toBe(false);
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps Start recording on offer, with the microphone never opened, when Lovekeep can't be reached for an upload slot", async () => {
    const { api, sessionStore, audioRecorder } = await recordingSetUp();
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    api.setUnreachable(new Set(["requestUploadSlot"]));

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Start recording" })).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(false);
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("lets an upload finish after the screen goes, then removes a recording it couldn't upload", async () => {
    const { audioRecorder, recordingUploader } = await recordingWithStorage("unreachable");
    const release = recordingUploader.holdPuts();
    const stopping = fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    await new Promise((settled) => realSetImmediate(settled));

    await act(() => router.back());
    release();
    await stopping;
    await new Promise((settled) => realSetImmediate(settled));

    expect(audioRecorder.isRecording()).toBe(false);
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  const recordingUploading = async (storage: "reachable" | "unreachable") => {
    const { app, api, audioRecorder, recordingUploader } = await recordingWithStorage(storage);
    const release = recordingUploader.holdPuts();
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    await screen.findByText("Uploading your recording…");
    const uploadEnds = () =>
      act(async () => {
        release();
        await new Promise((settled) => realSetImmediate(settled));
      });
    const askToLeave = async () => {
      await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));
      return within(screen.getByTestId("leave-during-upload"));
    };
    return { app, api, audioRecorder, uploadEnds, askToLeave };
  };

  const leaveDuringTheUpload = async (storage: "reachable" | "unreachable") => {
    const upload = await recordingUploading(storage);
    const question = await upload.askToLeave();
    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Go home" }));
    expect(upload.app.getPathname()).toBe("/");
    expect(upload.audioRecorder.recordingsOnDevice()).toHaveLength(1);
    return upload;
  };

  it("offers staying before going home during an upload, ignores a double tap, and uploads once you stay", async () => {
    const { app, uploadEnds, askToLeave } = await recordingUploading("reachable");

    const question = await askToLeave();
    expect(question.getByText("Go home while this uploads? It keeps uploading. If it fails, the recording is deleted and the meeting ends.")).toBeOnTheScreen();
    expectAnswersInOrder(question, ["Stay here", "Go home"], "dark");
    await fireEvent.press(question.getByRole("button", { name: "Go home" }));
    expect(app.getPathname()).toBe("/record");

    await fireEvent.press(question.getByRole("button", { name: "Stay here" }));
    expect(screen.getByText("Uploading your recording…")).toBeOnTheScreen();
    expect(screen.queryByTestId("leave-during-upload")).toBeNull();
    await uploadEnds();
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it("uploads the Meeting after you go home during the upload", async () => {
    const { api, audioRecorder, uploadEnds } = await leaveDuringTheUpload("reachable");
    await uploadEnds();

    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("leaves nothing on the phone when an upload you went home from can't get through", async () => {
    const { api, audioRecorder, uploadEnds } = await leaveDuringTheUpload("unreachable");
    await uploadEnds();

    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps the recording, and offers the upload again, when the upload fails while asked", async () => {
    const { audioRecorder, uploadEnds, askToLeave } = await recordingUploading("unreachable");
    await askToLeave();

    await uploadEnds();

    expect(await screen.findByRole("button", { name: "Try the upload again" })).toBeOnTheScreen();
    expect(screen.queryByTestId("leave-during-upload")).toBeNull();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  });

  const openTheRecorderAgain = async (storage: "reachable" | "unreachable") => {
    const upload = await leaveDuringTheUpload(storage);
    await fireEvent.press(await screen.findByRole("button", { name: "Record the meeting" }));
    expect(await screen.findByText("Uploading your recording…")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).toBeNull();
    expect(upload.audioRecorder.recordingsOnDevice()).toHaveLength(1);
    return upload;
  };

  it("offers no Start while an earlier recording uploads, then says it's uploaded", async () => {
    const { uploadEnds } = await openTheRecorderAgain("reachable");

    await uploadEnds();

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it("says the Meeting is over once an earlier recording couldn't upload, with nothing left on the phone", async () => {
    const { audioRecorder, uploadEnds } = await openTheRecorderAgain("unreachable");

    await uploadEnds();

    expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("goes home unasked while an earlier recording uploads, and loads nothing once that ends", async () => {
    const { app, api, uploadEnds } = await openTheRecorderAgain("reachable");
    await fireEvent.press(screen.getByRole("button", { name: "Back to home" }));
    expect(app.getPathname()).toBe("/");
    await screen.findByRole("button", { name: "Record the meeting" });
    // Only the call itself shows this: a screen that has gone displays nothing.
    const getMeeting = jest.spyOn(api, "getMeeting");

    await uploadEnds();

    expect(getMeeting).not.toHaveBeenCalled();
  });

  it("asks about the upload, not the held recording, when Back to home follows Try again at once", async () => {
    const { audioRecorder, recordingUploader } = await recordingWithStorage("unreachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    const tryAgain = await screen.findByRole("button", { name: "Try the upload again" });
    const backToHome = screen.getByRole("button", { name: "Back to home" });
    const release = recordingUploader.holdPuts();

    await act(async () => {
      await fireEvent.press(tryAgain);
      await fireEvent.press(backToHome);
    });

    expect(screen.getByTestId("leave-during-upload")).toBeOnTheScreen();
    expect(screen.queryByTestId("discard-held-recording")).toBeNull();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    await act(async () => release());
  });

  const signOutDuringTheUpload = async () => {
    const upload = await leaveDuringTheUpload("reachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));
    const question = within(await screen.findByTestId("sign-out-during-upload"));
    return { ...upload, question };
  };

  it("offers staying signed in before signing out during an upload, which then finishes", async () => {
    const { api, audioRecorder, uploadEnds, question } = await signOutDuringTheUpload();
    expect(
      question.getByText("Sign out while your recording uploads? If it doesn't get through, the recording is deleted and the meeting ends."),
    ).toBeOnTheScreen();
    expectAnswersInOrder(question, ["Stay signed in", "Sign out"]);

    await fireEvent.press(question.getByRole("button", { name: "Stay signed in" }));
    expect(screen.queryByTestId("sign-out-during-upload")).toBeNull();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    await uploadEnds();

    expect(api.meetingInProgress("alex-apple-token")).toBeUndefined();
  });

  it("signs out during an upload once you confirm, leaving nothing on the phone or in the way of the next sign-in", async () => {
    const { audioRecorder, uploadEnds, question } = await signOutDuringTheUpload();
    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);

    await fireEvent.press(screen.getByRole("button", { name: "Get started" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign in with Apple" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Record the meeting" }));
    expect(await screen.findByRole("button", { name: "Start recording" })).toBeOnTheScreen();
    await uploadEnds();
  });

  it("takes the sign-out question away when the upload ends first", async () => {
    const { uploadEnds } = await signOutDuringTheUpload();

    await uploadEnds();

    expect(screen.queryByTestId("sign-out-during-upload")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled();
  });

  it("asks one question at a time about your data", async () => {
    const { uploadEnds } = await leaveDuringTheUpload("reachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    expect(screen.getByTestId("delete-household")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    expect(screen.getByTestId("sign-out-during-upload")).toBeOnTheScreen();
    expect(screen.queryByTestId("delete-household")).toBeNull();
    await uploadEnds();
  });

  it("says beside the question when signing out during an upload couldn't reach Lovekeep", async () => {
    const { api, audioRecorder, uploadEnds, question } = await signOutDuringTheUpload();
    api.setUnreachable(new Set(["unregisterDeviceToken"]));
    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Sign out" }));

    expect(await question.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    await uploadEnds();
    expect(screen.queryByTestId("sign-out-during-upload")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
  });

  it("signs out at once when the upload has ended", async () => {
    const { uploadEnds } = await leaveDuringTheUpload("reachable");
    await uploadEnds();
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("removes what a failed stop left on the phone, and offers recording again", async () => {
    const { api, sessionStore } = await recordingSetUp();
    const audioRecorder = makeFakeAudioRecorder({ failToStop: true });
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("This phone couldn't record. Please try again.");
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("says when the Agenda can't be loaded while recording, and loads it on a retry", async () => {
    const { api, sessionToken, sessionStore, audioRecorder } = await recordingSetUp();
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await renderApp({ api, sessionStore, audioRecorder });
    await consentedFromHome();
    api.setUnreachable(new Set(["getAgenda"]));

    await fireEvent.press(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
    expect(audioRecorder.isRecording()).toBe(true);
  });

  it("keeps the recording when storage can't be reached, and uploads it on a retry", async () => {
    const { api, audioRecorder, recordingUploader } = await recordingWithStorage("unreachable");

    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    expect(api.meetingInProgress("alex-apple-token")?.status).toBe("in-progress");
    recordingUploader.setReachable(true);
    await fireEvent.press(screen.getByRole("button", { name: "Try the upload again" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  });

  it("keeps a recording refused for want of a subscription while the screen is open, and uploads it on a retry once subscribed", async () => {
    const { api } = await recordingWithStorage("reachable");
    api.holdPastMeeting("alex-apple-token", new Date("2026-10-25T17:00:00.000Z"));
    api.setSubscribed("alex-apple-token", false);
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Lovekeep has already used your free meeting. It can take this one once you subscribe.");
    expect(screen.getByText("Leaving this screen discards the recording and ends the meeting.")).toBeOnTheScreen();
    api.setSubscribed("alex-apple-token", true);
    await fireEvent.press(screen.getByRole("button", { name: "Try the upload again" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it.each(["lovekeep://x", "lovekeep://consent", "lovekeep://"])(
    "stays on the recorder when %s is opened mid-recording, and uploads on Stop",
    async (link) => {
      const { app, api, sessionToken, audioRecorder, meeting } = await recordingFromHome();

      await openLink(link);

      expect(app.getPathname()).toBe("/record");
      expect(audioRecorder.isRecording()).toBe(true);
      await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));
      expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
      const stored = meeting && (await api.getMeeting(sessionToken, meeting.id));
      expect(stored?.ok && stored.value.status).toBe("uploaded");
    },
  );

  it("keeps a recording held for a retry when a link is opened", async () => {
    const { app, audioRecorder, recordingUploader } = await recordingWithStorage("unreachable");
    await fireEvent.press(await screen.findByRole("button", { name: "Stop and upload" }));
    await screen.findByRole("button", { name: "Try the upload again" });

    await openLink("lovekeep://x");

    expect(app.getPathname()).toBe("/record");
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    recordingUploader.setReachable(true);
    await fireEvent.press(screen.getByRole("button", { name: "Try the upload again" }));
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it("follows links again once the recording is uploaded", async () => {
    const { app } = await recordingFromHome();
    await fireEvent.press(screen.getByRole("button", { name: "Stop and upload" }));
    await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.");

    await openLink("lovekeep://household");

    expect(app.getPathname()).toBe("/household");
  });

  it("follows links again once the recorder is left mid-recording", async () => {
    const { app, audioRecorder } = await recordingFromHome();
    await act(() => router.back());
    await waitFor(() => expect(audioRecorder.isRecording()).toBe(false));

    await openLink("lovekeep://household");

    expect(app.getPathname()).toBe("/household");
  });
});

describe("Home's tiles", () => {
  const MOCKUP_TILE_PADDING = 18;
  const MOCKUP_TILE_GAP = 12;

  it.each(Object.values(HOME_TILES))("include %s, named for screen readers", async (tile) => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    expect(await screen.findByRole("button", { name: tile })).toHaveTextContent(tile);
  });

  it.each([
    [HOME_TILES.agenda, HOME_TILES.toTalkAbout],
    [HOME_TILES.schedule, HOME_TILES.importantDates],
    [HOME_TILES.pastMeetings, HOME_TILES.actionItems],
  ])("%s and %s share a height", async (tile, neighbour) => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    const row = (await screen.findByRole("button", { name: tile })).parent;

    expect(row).toBe(screen.getByRole("button", { name: neighbour }).parent);
    expect(row).toHaveStyle({ alignItems: "stretch" });
  });

  it("sit the mockup's gap apart across and down, with the mockup's padding", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    const agenda = await screen.findByRole("button", { name: HOME_TILES.agenda });
    const firstRow = agenda.parent;
    const secondRow = screen.getByRole("button", { name: HOME_TILES.schedule }).parent;

    expect(agenda).toHaveStyle({ padding: MOCKUP_TILE_PADDING });
    expect(firstRow).toHaveStyle({ gap: MOCKUP_TILE_GAP });
    expect(firstRow?.parent).toBe(secondRow?.parent);
    expect(firstRow?.parent).toHaveStyle({ gap: MOCKUP_TILE_GAP });
  });
});

describe("the way back", () => {
  const pressBack = async () => fireEvent.press(await screen.findByRole("button", { name: "Back" }));

  it.each([
    HOME_TILES.agenda,
    HOME_TILES.schedule,
    HOME_TILES.importantDates,
    HOME_TILES.pastMeetings,
    HOME_TILES.actionItems,
    "Edit names",
    "Your data",
    "Start a meeting now",
  ])("leads home from the screen %s opens", async (opener) => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: opener }));
    expect(app.getPathname()).not.toBe("/");

    await pressBack();

    expect(app.getPathname()).toBe("/");
    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it("goes one screen at a time, not straight home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.pastMeetings }));
    await act(() => router.push("/transcript"));

    await pressBack();

    expect(app.getPathname()).toBe("/meetings");
  });

  it("leads home from a screen a link opened the app on, with nothing behind it", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore, openedAt: "/agenda" });
    await screen.findByText("Next meeting's agenda");

    await pressBack();

    expect(app.getPathname()).toBe("/");
    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  });

  it.each([
    [HOME_TILES.agenda, "getAgenda"],
    [HOME_TILES.schedule, "getMeetingSchedule"],
    [HOME_TILES.pastMeetings, "listPastMeetings"],
  ] as const)("is there while the screen %s opens is still loading", async (opener, call) => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore });
    const tile = await screen.findByRole("button", { name: opener });
    api.holdReplies(call);
    await fireEvent.press(tile);

    await pressBack();

    expect(app.getPathname()).toBe("/");
  });

  it("leaves a Member where they went when a save they walked away from goes through", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const app = await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: "Edit names" }));
    await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Samuel");
    const release = api.holdReplies("updateHousehold");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await pressBack();
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.schedule }));

    release();
    await act(() => new Promise((settled) => realSetImmediate(settled)));

    const household = await api.getHousehold(sessionToken);
    expect(household.ok && household.value.members[1]?.name).toBe("Samuel");
    expect(app.getPathname()).toBe("/schedule");
  });

  it("waits while the Household is being deleted, so a failed deletion is seen", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    const release = api.holdReplies("deleteHousehold");
    await confirmDeletingEverything();

    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    api.setUnreachable(new Set(["deleteHousehold"]));
    release();
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
  });

  it.each([
    ["Export our data", "exportHousehold"],
    ["Sign out", "unregisterDeviceToken"],
  ] as const)("stays open during %s", async (action, call) => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: "Your data" }));
    api.holdReplies(call);
    const button = await screen.findByRole("button", { name: action });
    await fireEvent.press(button);

    expect(button).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeEnabled();
  });

  it("leads from signing in back to what Lovekeep is", async () => {
    const app = await renderApp({ api: apiKnowingAlex(), sessionStore: makeFakeSessionStore() });
    await fireEvent.press(await screen.findByRole("button", { name: "Get started" }));

    await pressBack();

    expect(app.getPathname()).toBe("/onboarding");
  });

  it("isn't offered on home, where there is nothing to go back to", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await screen.findByText("Welcome, Alex & Sam");

    expect(screen.queryByRole("button", { name: "Back" })).not.toBeOnTheScreen();
  });
});

describe("the Agenda preview", () => {
  const openAgenda = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.agenda }));
  };

  it("previews the next Meeting with the Topics to talk about", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.setMeetingSchedule(sessionToken, {
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
    });
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByRole("header", { name: "Next meeting's agenda" })).toBeOnTheScreen();
    expect(
      screen.getByText("Your next meeting is Tuesday, November 3, 2026 at 7:00 PM."),
    ).toBeOnTheScreen();
    expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
  });

  it("marks each Topic with the initial of the Member who added it", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.addTopic(sessionToken, { text: "Plan a weekend away", private: false });
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByRole("image", { name: "Alex" })).toHaveTextContent("A");
  });

  it("leaves a Private Topic added in the inbox off the preview until Consent is given", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Feeling stretched at work");
    await fireEvent(screen.getByRole("switch", { name: "Make it private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Feeling stretched at work");

    await openAgenda();

    expect(await screen.findByText("Private topics appear here once you both agree to record the meeting.")).toBeOnTheScreen();
    expect(screen.queryByText("Feeling stretched at work")).not.toBeOnTheScreen();
    expect(screen.getByText("No topics to show yet.")).toBeOnTheScreen();
  });

  it("shows your Private Topics, marked private, once Consent is given", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.addTopic(sessionToken, { text: "Feeling stretched at work", private: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await api.recordConsent(sessionToken, started.value.id);
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByText("Feeling stretched at work")).toBeOnTheScreen();
    expect(screen.getByText("Private")).toBeOnTheScreen();
    expect(screen.queryByText(/^Private topics appear here/)).not.toBeOnTheScreen();
  });

  it("says when no Meeting is scheduled, or nothing is new yet", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByText(/No meeting is scheduled/)).toBeOnTheScreen();
    expect(screen.getByText("No topics to show yet.")).toBeOnTheScreen();
    expect(screen.getByText("No important dates in the next 28 days.")).toBeOnTheScreen();
  });

  it("brings up the important dates coming up soon", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.addImportantDate(sessionToken, { kind: "anniversary", title: "Wedding", month: 11, day: 20, leadTimeDays: 14, year: 2019 });
    await api.addImportantDate(sessionToken, { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 });
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByText("Wedding")).toBeOnTheScreen();
    expect(screen.getByText("Anniversary · Friday, November 20")).toBeOnTheScreen();
    expect(screen.queryByText("Mom")).not.toBeOnTheScreen();
  });

  it("previews the Meeting under way once it has started", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.startMeeting(sessionToken);
    await renderApp({ api, sessionStore });

    await openAgenda();

    expect(await screen.findByText("Your meeting is under way.")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "This meeting's agenda" })).toBeOnTheScreen();
    expect(screen.queryByText("Next meeting's agenda")).not.toBeOnTheScreen();
  });

  it("offers a retry when Lovekeep can't be reached", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["getAgenda"]));

    await openAgenda();
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/No meeting is scheduled/)).toBeOnTheScreen();
  });
});

describe("the Topic Inbox", () => {
  const topicsOnScreen = () => screen.queryAllByTestId("topic-text").map((node) => node.props.children);

  const topicsKept = async (api: ReturnType<typeof apiKnowingAlex>, sessionToken: string) => {
    const listed = await api.listTopics(sessionToken);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.topics;
  };

  const deviceWithTopics = async (...texts: readonly string[]) => {
    const device = await signedInDevice({ withHousehold: true });
    for (const text of texts) {
      const added = await device.api.addTopic(device.sessionToken, { text, private: false });
      if (!added.ok) throw new Error(added.error);
    }
    return device;
  };

  it("marks each Topic with the initial of the Member who added it", async () => {
    const { api, sessionStore } = await deviceWithTopics("Plan a weekend away");
    await renderApp({ api, sessionStore });

    await screen.findByText("Plan a weekend away");

    expect(screen.getByRole("image", { name: "Alex" })).toHaveTextContent("A");
  });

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

  const from = (name: string) => screen.getByRole("radio", { name: `From ${name}` });

  it("comes from you unless your partner is chosen, and goes back to you for the next one", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    const add = async (text: string) => {
      await fireEvent.changeText(await screen.findByLabelText("New topic"), text);
      await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    };

    await add("Plan a weekend away");
    expect(await screen.findByText("Added to your list: “Plan a weekend away”")).toBeOnTheScreen();
    expect(from("Alex")).toBeSelected();
    expect(from("Sam")).not.toBeSelected();
    await fireEvent.press(from("Sam"));
    await add("Daycare costs");
    expect(await screen.findByText("Added to your list, from Sam: “Daycare costs”")).toBeOnTheScreen();
    expect(from("Alex")).toBeSelected();
    expect(from("Sam")).not.toBeSelected();
    await add("Swim lessons");
    expect(await screen.findByText("Added to your list: “Swim lessons”")).toBeOnTheScreen();

    const household = await api.getHousehold(sessionToken);
    const [alex, sam] = household.ok ? household.value.members : [];
    expect(await topicsKept(api, sessionToken)).toMatchObject([
      { text: "Plan a weekend away", author: alex?.id },
      { text: "Daycare costs", author: sam?.id },
      { text: "Swim lessons", author: alex?.id },
    ]);
  });

  it("shows a Topic from your partner in their colour, and counts it under their name on Home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Daycare costs");
    await fireEvent.press(from("Sam"));
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("image", { name: "Sam" })).toHaveStyle({
      backgroundColor: themes.light.member.teal.solid,
    });
    expect(screen.queryByRole("image", { name: "Alex" })).toBeNull();

    await act(() => router.push("/agenda"));
    await act(() => router.back());
    expect(await screen.findByText("1 from Sam")).toBeOnTheScreen();
    expect(screen.queryByText(/^\d+ from Alex$/)).toBeNull();
  });

  it("offers making a Topic private only while it's your own, and says when choosing your partner drops it", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    const privateSwitch = () => screen.queryByRole("switch", { name: "Make it private" });
    const notPrivate = () => screen.queryByText("Only your own topics can be private. This one won't be.");
    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Daycare costs");
    await fireEvent.press(from("Sam"));
    expect(privateSwitch()).toBeNull();
    expect(notPrivate()).toBeNull();
    await fireEvent.press(from("Alex"));
    await fireEvent(screen.getByRole("switch", { name: "Make it private" }), "valueChange", true);

    await fireEvent.press(from("Sam"));
    expect(privateSwitch()).toBeNull();
    expect(screen.queryByText(/^A private topic is kept out/)).toBeNull();
    expect(notPrivate()).toBeOnTheScreen();
    await fireEvent.press(from("Alex"));
    expect(privateSwitch()).toBeChecked();
    expect(notPrivate()).toBeNull();
    await fireEvent.press(from("Sam"));
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Added to your list, from Sam: “Daycare costs”")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Daycare costs", private: false }]);
    expect(notPrivate()).toBeNull();
    expect(privateSwitch()).not.toBeChecked();
  });

  it("names the Topic just added in the form, until it's removed or the Member leaves Home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    const add = async (text: string) => {
      await fireEvent.changeText(await screen.findByLabelText("New topic"), text);
      await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    };

    await add("Daycare costs");
    expect(await screen.findByText("Added to your list: “Daycare costs”")).toBeOnTheScreen();
    await add("Swim lessons");
    expect(await screen.findByText("Added to your list: “Swim lessons”")).toBeOnTheScreen();
    expect(screen.queryByText("Added to your list: “Daycare costs”")).not.toBeOnTheScreen();

    const question = await askToRemove("Swim lessons");
    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(screen.queryByText(/^Added to your list/)).not.toBeOnTheScreen());

    await add("Plan a weekend away");
    await screen.findByText("Added to your list: “Plan a weekend away”");
    await act(() => router.push("/agenda"));
    await act(() => router.back());
    expect(await screen.findByLabelText("New topic")).toBeOnTheScreen();
    expect(screen.queryByText(/^Added to your list/)).not.toBeOnTheScreen();
  });

  it("doesn't name a Topic whose answer lands after the Member has left Home", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Daycare costs");
    const release = api.holdReplies("addTopic");
    await act(async () => {
      void screen.getByLabelText("New topic").props.onSubmitEditing();
    });

    await act(() => router.push("/agenda"));
    await act(async () => release());
    await act(() => router.back());

    expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
    expect(screen.queryByText(/^Added to your list/)).not.toBeOnTheScreen();
  });

  it("confirms a private Topic without repeating what it says", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Surprise party");
    await fireEvent(screen.getByRole("switch", { name: "Make it private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Private topic added to your list")).toBeOnTheScreen();
    expect(screen.getAllByText(/Surprise party/)).toHaveLength(1);
  });

  it("says in the form when adding failed, and by the list when moving a Topic did", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs", "Swim lessons");
    await renderApp({ api, sessionStore });
    const moveUp = await screen.findByRole("button", { name: "Up “Swim lessons”" });
    const form = within(screen.getByTestId("add-topic"));
    api.setUnreachable(new Set(["reorderTopics"]));

    await fireEvent.press(form.getByRole("button", { name: "Add" }));
    expect(await form.findByRole("alert")).toHaveTextContent("Type something to talk about first.");
    await fireEvent.press(moveUp);

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(form.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("is asked to type something before adding", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "   ");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Type something to talk about first.")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toEqual([]);
  });

  it("keeps what was typed and whose it is, and says so, when adding can't reach Lovekeep", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["addTopic"]));

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Plan a weekend away");
    await fireEvent.press(from("Sam"));
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByLabelText("New topic").props.value).toBe("Plan a weekend away");
    expect(from("Sam")).toBeSelected();
    api.setUnreachable(false);
    expect(await topicsKept(api, sessionToken)).toEqual([]);
  });

  it("keeps a Topic private when adding can't reach Lovekeep, so trying again adds it as private", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["addTopic"]));

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Surprise party");
    await fireEvent(screen.getByRole("switch", { name: "Make it private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByRole("switch", { name: "Make it private" })).toBeChecked();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Private topic added to your list")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Surprise party", private: true }]);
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

  it("is told when a Topic holds hidden characters", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await fireEvent.changeText(await screen.findByLabelText("New topic"), "Daycare \u202Estsoc");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("This topic has hidden characters. Retype it and try again.")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toEqual([]);
  });

  it("marks private a stored Topic whose text the Topic text rule would refuse, leaving its text alone", async () => {
    const spoofed = "Daycare \u202Estsoc";
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    api.storeTopic(sessionToken, { text: spoofed, private: false });
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: `Edit “${spoofed}”` }));
    await fireEvent(screen.getByRole("switch", { name: "Private" }), "valueChange", true);
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Private")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: spoofed, private: true }]);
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

  const askToRemove = async (text: string) => {
    await fireEvent.press(await screen.findByRole("button", { name: `Remove “${text}”` }));
    return within(await screen.findByTestId("remove-topic"));
  };

  it("removes a Topic only once that's confirmed", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Plan a weekend away", "Daycare costs");
    await renderApp({ api, sessionStore });

    const question = await askToRemove("Plan a weekend away");
    expect(question.getByText("Remove “Plan a weekend away”? You can't get it back.")).toBeOnTheScreen();
    expect(await topicsKept(api, sessionToken)).toHaveLength(2);
    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));

    await waitFor(() => expect(topicsOnScreen()).toEqual(["Daycare costs"]));
    expect(screen.queryByTestId("remove-topic")).toBeNull();
    expect(await topicsKept(api, sessionToken)).toMatchObject([{ text: "Daycare costs" }]);
  });

  it("offers keeping a Topic before removing it, and ignores a double tap", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });

    const question = await askToRemove("Daycare costs");
    expectAnswersInOrder(question, ["Keep it", "Remove it"]);
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));
    expect(await topicsKept(api, sessionToken)).toHaveLength(1);

    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));
    expect(topicsOnScreen()).toEqual(["Daycare costs"]);
    expect(await topicsKept(api, sessionToken)).toHaveLength(1);
  });

  it("says once, beside the question, when Lovekeep can't be reached to remove a Topic, which stays", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    const question = await askToRemove("Daycare costs");
    aSecondPasses();

    api.setUnreachable(new Set(["removeTopic"]));
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));

    expect(await question.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await topicsKept(api, sessionToken)).toHaveLength(1);
  });

  it("says a failed add in the form, not beside a removal that failed before it", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    const question = await askToRemove("Daycare costs");
    aSecondPasses();
    api.setUnreachable(new Set(["removeTopic"]));
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));
    await question.findByRole("alert");

    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Type something to talk about first.")).toBeOnTheScreen();
    expect(question.queryByRole("alert")).toBeNull();
  });

  it("asks about one Topic at a time, and ignores a double tap on the second question too", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics("Plan a weekend away", "Daycare costs");
    await renderApp({ api, sessionStore });
    await askToRemove("Plan a weekend away");
    aSecondPasses();

    const question = await askToRemove("Daycare costs");
    expect(screen.getAllByTestId("remove-topic")).toHaveLength(1);
    expect(question.getByText(/^Remove “Daycare costs”/)).toBeOnTheScreen();
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));

    expect(await topicsKept(api, sessionToken)).toHaveLength(2);
  });

  it("leaves a failed add in the form when a Topic is kept", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    await screen.findByText("Daycare costs");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));
    await screen.findByText("Type something to talk about first.");

    const question = await askToRemove("Daycare costs");
    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));

    expect(screen.getByText("Type something to talk about first.")).toBeOnTheScreen();
  });

  it("says a removal failed beside its question even when a Topic was added from the keyboard meanwhile", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    const question = await askToRemove("Daycare costs");
    aSecondPasses();
    const release = api.holdReplies("removeTopic");
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));

    await fireEvent.changeText(screen.getByLabelText("New topic"), "Swim lessons");
    const submitted = fireEvent(screen.getByLabelText("New topic"), "submitEditing");
    api.setUnreachable(new Set(["removeTopic"]));
    release();
    await submitted;
    await screen.findByText("Swim lessons");

    expect(await question.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });

  it("holds back the answers to a question until every call behind them has ended", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    await renderApp({ api, sessionStore });
    const question = await askToRemove("Daycare costs");
    aSecondPasses();
    const releaseRemoval = api.holdReplies("removeTopic");
    const releaseAdd = api.holdReplies("addTopic");
    await fireEvent.press(question.getByRole("button", { name: "Remove it" }));
    await fireEvent.changeText(screen.getByLabelText("New topic"), "Swim lessons");
    await act(async () => {
      void screen.getByLabelText("New topic").props.onSubmitEditing();
    });

    api.setUnreachable(new Set(["removeTopic"]));
    releaseRemoval();
    expect(await question.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(question.getByRole("button", { name: "Keep it" })).toBeDisabled();

    releaseAdd();
    expect(await screen.findByText("Swim lessons")).toBeOnTheScreen();
    expect(question.getByRole("button", { name: "Keep it" })).toBeEnabled();
  });

  it("reorders Topics a place at a time", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithTopics(
      "Plan a weekend away",
      "Daycare costs",
      "Swim lessons",
    );
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: "Up “Swim lessons”" }));
    await waitFor(() =>
      expect(topicsOnScreen()).toEqual(["Plan a weekend away", "Swim lessons", "Daycare costs"]),
    );
    await fireEvent.press(screen.getByRole("button", { name: "Down “Plan a weekend away”" }));

    await waitFor(() =>
      expect(topicsOnScreen()).toEqual(["Swim lessons", "Plan a weekend away", "Daycare costs"]),
    );
    expect((await topicsKept(api, sessionToken)).map(({ text }) => text)).toEqual([
      "Swim lessons",
      "Plan a weekend away",
      "Daycare costs",
    ]);
    expect(screen.queryByRole("button", { name: "Up “Swim lessons”" })).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Down “Daycare costs”" })).not.toBeOnTheScreen();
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
    await api.deleteHousehold(sessionToken);

    await fireEvent.changeText(screen.getByLabelText("New topic"), "Plan a weekend away");
    await fireEvent.press(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
    expect(await sessionStore.load()).toBeUndefined();
  });

  it("can try loading the inbox again when Lovekeep can't be reached", async () => {
    const { api, sessionStore } = await deviceWithTopics("Daycare costs");
    api.setUnreachable(new Set(["listTopics"]));
    await renderApp({ api, sessionStore });

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
  });
});

describe("ActionItems", () => {
  const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

  const deviceWithActionItems = async (...texts: readonly string[]) => {
    const device = await signedInDevice({ withHousehold: true });
    const household = await device.api.getHousehold(device.sessionToken);
    const you = household.ok && household.value.members.find((member) => member.you);
    if (!you) throw new Error("Alex wasn't set up");
    for (const text of texts) await device.api.addActionItem(device.sessionToken, { text, owner: you.id, dueOn: null });
    return device;
  };

  const openList = async ({ api, sessionStore }: Awaited<ReturnType<typeof signedInDevice>>) => {
    await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.actionItems }));
    await screen.findByRole("header", { name: "Who's doing what" });
  };

  const openTexts = async ({ api, sessionToken }: Awaited<ReturnType<typeof signedInDevice>>) => {
    const listed = await api.listActionItems(sessionToken);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.actionItems.map(({ text }) => text);
  };

  it.each(SCHEMES)("follows the phone into the %s theme", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      await openList(await deviceWithActionItems("Call the insurer"));

      expectInkOnGround(scheme, screen.getByRole("header", { name: "Who's doing what" }));
      expect(await screen.findByText("Call the insurer")).toHaveStyle({ color: themes[scheme].colours.ink });
    }));

  const BY_WHEN = "By when (optional)";
  const DECEMBER_11 = new Date("2026-12-11T17:00:00.000Z");

  const addFor = async (owner: string, text: string) => {
    await fireEvent.changeText(screen.getByLabelText("Something to do"), text);
    await fireEvent.press(screen.getByRole("radio", { name: owner }));
    await fireEvent.press(screen.getByRole("button", { name: "Add to the list" }));
  };

  it("adds one by hand for either Member, with no Meeting behind it", async () => {
    const device = await deviceWithActionItems();
    await openList(device);
    expect(await screen.findAllByText("Nothing to do right now.")).toHaveLength(2);

    await fireEvent.press(screen.getByRole("button", { name: BY_WHEN }));
    await pickOnPhone(BY_WHEN, DECEMBER_11);
    await addFor("Sam", "Book the cabin");

    expect(await screen.findByRole("checkbox", { name: "Book the cabin" })).not.toBeChecked();
    expect(screen.getByText("by Friday, December 11")).toBeOnTheScreen();
    expect(screen.getByText("Nothing to do right now.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Something to do")).toHaveDisplayValue("");
    expect(screen.getByRole("button", { name: BY_WHEN })).toHaveAccessibilityValue({ text: "No date" });
    expect(screen.getByRole("button", { name: BY_WHEN })).toBeCollapsed();
    expect(await openTexts(device)).toEqual(["Book the cabin"]);
  });

  it("offers the Household's today as the due date, in its time zone", async () => {
    const eveningOfNovember20InNewYork = new Date("2026-11-21T03:30:00.000Z");
    phoneClock = makeFakeClock(eveningOfNovember20InNewYork);
    const device = await deviceWithActionItems();
    await openList(device);
    await screen.findAllByText("Nothing to do right now.");

    await fireEvent.press(screen.getByRole("button", { name: BY_WHEN }));

    expect(screen.getByTestId(`${BY_WHEN} picker`)).toHaveProp("timeZoneName", "America/New_York");
    expect(screen.getByRole("button", { name: BY_WHEN })).toHaveAccessibilityValue({ text: "Friday, November 20, 2026" });
  });

  it("keeps the same text field after an add, so one tapped again while Lovekeep was saving keeps its keyboard", async () => {
    await openList(await deviceWithActionItems());
    await screen.findAllByText("Nothing to do right now.");
    const textField = screen.getByLabelText("Something to do");

    await addFor("Sam", "Book the cabin");
    await screen.findByRole("checkbox", { name: "Book the cabin" });

    expect(screen.getByLabelText("Something to do")).toBe(textField);
  });

  it("doesn't bring back the text just added when a date is picked through a calendar opened before the add", async () => {
    await openList(await deviceWithActionItems());
    await screen.findAllByText("Nothing to do right now.");
    await fireEvent.changeText(screen.getByLabelText("Something to do"), "Book the cabin");
    await fireEvent.press(screen.getByRole("button", { name: BY_WHEN }));
    const openedBeforeTheAdd = screen.getByTestId(`${BY_WHEN} picker`).props;
    await fireEvent.press(screen.getByRole("button", { name: "Add to the list" }));
    await screen.findByRole("checkbox", { name: "Book the cabin" });

    await act(() => openedBeforeTheAdd.onChange({ nativeEvent: { timestamp: DECEMBER_11.getTime() } }));

    expect(screen.getByLabelText("Something to do")).toHaveDisplayValue("");
    expect(screen.getByRole("button", { name: BY_WHEN })).toHaveAccessibilityValue({ text: "Friday, December 11, 2026" });
  });

  it("says in the form what was added and to whose list, each time", async () => {
    await openList(await deviceWithActionItems("Call the insurer"));
    await screen.findByText("Call the insurer");

    await addFor("Sam", "Book the cabin");
    expect(await screen.findByText("Added to Sam's list: “Book the cabin”")).toBeOnTheScreen();

    await addFor("Alex", "Renew the passport");
    expect(await screen.findByText("Added to Alex's list: “Renew the passport”")).toBeOnTheScreen();
    expect(screen.queryByText("Added to Sam's list: “Book the cabin”")).not.toBeOnTheScreen();
  });

  it("stops saying one was added once another add fails, or a change begins", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    await screen.findByText("Call the insurer");
    await addFor("Sam", "Book the cabin");
    await screen.findByText(/^Added to/);

    await addFor("Sam", "");
    expect(await screen.findByText("Write what there is to do first.")).toBeOnTheScreen();
    expect(screen.queryByText(/^Added to/)).not.toBeOnTheScreen();

    await addFor("Sam", "Renew the passport");
    await screen.findByText(/^Added to/);
    await fireEvent.press(screen.getByRole("button", { name: "Delete “Renew the passport”" }));
    expect(screen.queryByText(/^Added to/)).not.toBeOnTheScreen();
  });

  it("marks one done and offers to undo it right away", async () => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);

    await fireEvent.press(await screen.findByRole("checkbox", { name: "Call the insurer" }));
    expect(await screen.findByText("1 to do")).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Call the insurer" })).toBeChecked();
    expect(await openTexts(device)).toEqual(["Book the cabin"]);

    await fireEvent.press(screen.getByRole("button", { name: "Undo “Call the insurer”" }));
    expect(await screen.findByText("2 to do")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
    expect(await openTexts(device)).toEqual(["Call the insurer", "Book the cabin"]);
  });

  const cabinsId = ActionItemId.parse("2a000000-0000-4000-8000-000000000001");

  const deviceWithAMeetingsActionItemOwnedBy = async (owner: ActionItemView["owner"], ...addedByHand: readonly string[]) => {
    const device = await deviceWithActionItems(...addedByHand);
    const started = await device.api.startMeeting(device.sessionToken);
    if (!started.ok) throw new Error(started.error);
    device.api.summarizeMeeting("alex-apple-token", started.value.id, {
      transcript: { segments: [] },
      decisions: [],
      memories: [],
      actionItems: [
        { id: cabinsId, text: "Look at cabins", owner, dueOn: null },
      ],
    });
    return device;
  };

  const deviceWithAMeetingsActionItem = (...addedByHand: readonly string[]) =>
    deviceWithAMeetingsActionItemOwnedBy({ kind: "speaker", speaker: "Speaker 2" }, ...addedByHand);

  const ownerOption = (name: string) => screen.getByRole("radio", { name: `${name} “Look at cabins”` });

  it("shows a Meeting's ActionItem Lovekeep only has a speaker for under No owner yet, for either Member to be chosen", async () => {
    await openList(await deviceWithAMeetingsActionItem());

    expect(await screen.findByRole("header", { name: "No owner yet" })).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Look at cabins" })).toBeOnTheScreen();
    expect(screen.getByText("Speaker 2 in the meeting it came from")).toBeOnTheScreen();
    expect(ownerOption("Alex")).not.toBeSelected();
    expect(ownerOption("Sam")).not.toBeSelected();
    expect(screen.queryByRole("button", { name: /^(Edit|Delete)/ })).toBeNull();
  });

  it("gives a Meeting's ActionItem to a Member in one tap, and to the other in one more", async () => {
    const device = await deviceWithAMeetingsActionItem();
    await openList(device);
    await screen.findByRole("header", { name: "No owner yet" });
    const openCounts = () => screen.getAllByText(/^\d to do$/).map(({ props }) => props.children);

    await fireEvent.press(ownerOption("Sam"));
    await waitFor(() => expect(ownerOption("Sam")).toBeSelected());
    expect(screen.queryByRole("header", { name: "No owner yet" })).toBeNull();
    expect(screen.queryByText(/^Speaker 2/)).toBeNull();
    expect(openCounts()).toEqual(["0 to do", "1 to do"]);

    await fireEvent.press(ownerOption("Alex"));
    await waitFor(() => expect(ownerOption("Alex")).toBeSelected());
    expect(ownerOption("Sam")).not.toBeSelected();
    expect(openCounts()).toEqual(["1 to do", "0 to do"]);
  });

  it("gives a Meeting's ActionItem back to the Member shown when the other was chosen elsewhere", async () => {
    const device = await deviceWithAMeetingsActionItem();
    const household = await device.api.getHousehold(device.sessionToken);
    const [alex, sam] = household.ok ? household.value.members.map(({ id }) => id) : [];
    if (!alex || !sam) throw new Error("Alex and Sam weren't set up");
    const ownerHeld = async () => {
      const listed = await device.api.listActionItems(device.sessionToken);
      return listed.ok && listed.value.actionItems.find(({ id }) => id === cabinsId)?.owner;
    };
    await openList(device);
    await screen.findByRole("header", { name: "No owner yet" });
    await fireEvent.press(ownerOption("Alex"));
    await waitFor(() => expect(ownerOption("Alex")).toBeSelected());
    await device.api.chooseActionItemOwner(device.sessionToken, cabinsId, sam);
    expect(await ownerHeld()).toEqual({ kind: "member", memberId: sam });

    await fireEvent.press(ownerOption("Alex"));

    await waitFor(async () => expect(await ownerHeld()).toEqual({ kind: "member", memberId: alex }));
    expect(ownerOption("Alex")).toBeSelected();
  });

  it("holds the owner choice and the row's tick until Lovekeep answers, and keeps what was typed in another's edit", async () => {
    const device = await deviceWithAMeetingsActionItem("Call the insurer");
    await openList(device);
    const editor = await startEditing("Call the insurer");
    await fireEvent.changeText(editor.getByLabelText("Something to do"), "Call the bank");
    const release = device.api.holdReplies("chooseActionItemOwner");
    const rowControls = () => [ownerOption("Alex"), ownerOption("Sam"), screen.getByRole("checkbox", { name: "Look at cabins" })];

    await fireEvent.press(ownerOption("Alex"));
    for (const control of rowControls()) expect(control).toBeDisabled();
    expect(ownerOption("Alex")).not.toBeSelected();

    await act(async () => release());
    await waitFor(() => expect(ownerOption("Alex")).toBeSelected());
    for (const control of rowControls()) expect(control).toBeEnabled();
    expect(editor.getByLabelText("Something to do")).toHaveDisplayValue("Call the bank");
  });

  it("says once that a Meeting's ActionItem nobody took has no owner yet, and lets either Member be chosen", async () => {
    await openList(await deviceWithAMeetingsActionItemOwnedBy(null));

    expect(await screen.findByRole("header", { name: "No owner yet" })).toBeOnTheScreen();
    expect(screen.queryByText("No one yet")).toBeNull();

    await fireEvent.press(ownerOption("Sam"));
    await waitFor(() => expect(ownerOption("Sam")).toBeSelected());
    expect(screen.queryByRole("header", { name: "No owner yet" })).toBeNull();
  });

  it("offers no owner choice on one added by hand, nor on one just marked done", async () => {
    await openList(await deviceWithAMeetingsActionItem("Call the insurer"));
    await screen.findByText("Call the insurer");
    expect(screen.queryByRole("radio", { name: /Call the insurer/ })).toBeNull();

    await fireEvent.press(screen.getByRole("checkbox", { name: "Look at cabins" }));

    expect(await screen.findByRole("button", { name: "Undo “Look at cabins”" })).toBeOnTheScreen();
    expect(screen.queryByRole("radio", { name: /Look at cabins/ })).toBeNull();
  });

  it("stops saying one was added once an owner is chosen", async () => {
    await openList(await deviceWithAMeetingsActionItem());
    await screen.findByRole("header", { name: "No owner yet" });
    await addFor("Sam", "Book the cabin");
    await screen.findByText(/^Added to/);

    await fireEvent.press(ownerOption("Sam"));

    expect(screen.queryByText(/^Added to/)).toBeNull();
  });

  it("says at the top when Lovekeep can't be reached to choose an owner, and leaves the ActionItem as it was", async () => {
    const device = await deviceWithAMeetingsActionItem();
    await openList(device);
    await screen.findByRole("header", { name: "No owner yet" });

    device.api.setUnreachable(true);
    await fireEvent.press(ownerOption("Sam"));
    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "No owner yet" })).toBeOnTheScreen();
    expect(ownerOption("Sam")).not.toBeSelected();

    device.api.setUnreachable(false);
    await fireEvent.press(ownerOption("Sam"));
    await waitFor(() => expect(ownerOption("Sam")).toBeSelected());
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  it.each([
    ["an edit", "Edit", "action-item-editor"],
    ["a delete question", "Delete", "delete-action-item"],
  ])("says an owner couldn't be chosen at the top, not beside %s open on another", async (_, open, testId) => {
    const device = await deviceWithAMeetingsActionItem("Call the insurer");
    await openList(device);
    await fireEvent.press(await screen.findByRole("button", { name: `${open} “Call the insurer”` }));
    device.api.setUnreachable(true);

    await fireEvent.press(ownerOption("Sam"));

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(within(screen.getByTestId(testId)).queryByText(UNREACHABLE)).toBeNull();
  });

  const startEditing = async (text: string) => {
    await fireEvent.press(await screen.findByRole("button", { name: `Edit “${text}”` }));
    const editor = within(await screen.findByTestId("action-item-editor"));
    expect(editor.getByRole("header", { name: `Change “${text}”` })).toBeOnTheScreen();
    return editor;
  };

  const openDeleteQuestion = async (text: string) => {
    await fireEvent.press(await screen.findByRole("button", { name: `Delete “${text}”` }));
    const question = within(await screen.findByTestId("delete-action-item"));
    expect(question.getByText(`Delete “${text}”? You can't get it back.`)).toBeOnTheScreen();
    return question;
  };

  const askToDelete = async (text: string) => {
    const question = await openDeleteQuestion(text);
    aSecondPasses();
    return question;
  };

  const deleteElsewhere = async ({ api, sessionToken }: Awaited<ReturnType<typeof signedInDevice>>, text: string) => {
    const listed = await api.listActionItems(sessionToken);
    const actionItem = listed.ok && listed.value.actionItems.find((each) => each.text === text);
    if (!actionItem) throw new Error(`${text} isn't on the list`);
    await api.removeActionItem(sessionToken, actionItem.id);
  };

  it("edits the text, owner and due date of one added by hand", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);

    const editor = await startEditing("Call the insurer");
    expect(editor.getByLabelText("Something to do")).toHaveDisplayValue("Call the insurer");
    expect(editor.getByRole("radio", { name: "Alex" })).toBeSelected();
    await fireEvent.changeText(editor.getByLabelText("Something to do"), "Call the bank");
    await fireEvent.press(editor.getByRole("radio", { name: "Sam" }));
    await fireEvent.press(editor.getByRole("button", { name: BY_WHEN }));
    await pickOnPhone(BY_WHEN, DECEMBER_11);
    await fireEvent.press(editor.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("checkbox", { name: "Call the bank" })).toBeOnTheScreen();
    expect(screen.getByText("by Friday, December 11")).toBeOnTheScreen();
    expect(screen.queryByTestId("action-item-editor")).toBeNull();
    const household = await device.api.getHousehold(device.sessionToken);
    const sam = household.ok && household.value.members.find(({ name }) => name === "Sam");
    if (!sam) throw new Error("Sam wasn't set up");
    const listed = await device.api.listActionItems(device.sessionToken);
    expect(listed.ok && listed.value.actionItems).toEqual([
      expect.objectContaining({ text: "Call the bank", owner: { kind: "member", memberId: sam.id }, dueOn: "2026-12-11" }),
    ]);
  });

  it("clears the due date of one added by hand", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const editor = await startEditing("Call the insurer");
    await fireEvent.press(editor.getByRole("button", { name: BY_WHEN }));
    await pickOnPhone(BY_WHEN, DECEMBER_11);
    await fireEvent.press(editor.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("by Friday, December 11")).toBeOnTheScreen();

    const again = await startEditing("Call the insurer");
    await fireEvent.press(again.getByRole("button", { name: `Clear ${BY_WHEN}` }));
    await fireEvent.press(again.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("checkbox", { name: "Call the insurer" })).toBeOnTheScreen();
    expect(screen.queryByText("by Friday, December 11")).not.toBeOnTheScreen();
    const listed = await device.api.listActionItems(device.sessionToken);
    expect(listed.ok && listed.value.actionItems.map(({ dueOn }) => dueOn)).toEqual([null]);
  });

  it("leaves one as it was when the edit is cancelled", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);

    const editor = await startEditing("Call the insurer");
    await fireEvent.changeText(editor.getByLabelText("Something to do"), "Call the bank");
    await fireEvent.press(editor.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByRole("checkbox", { name: "Call the insurer" })).toBeOnTheScreen();
    expect(await openTexts(device)).toEqual(["Call the insurer"]);
  });

  it("says beside the edit what's wrong with it or that Lovekeep can't be reached, and keeps what was typed", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const editor = await startEditing("Call the insurer");

    await fireEvent.changeText(editor.getByLabelText("Something to do"), " ");
    await fireEvent.press(editor.getByRole("button", { name: "Save" }));
    expect(await editor.findByText("Write what there is to do first.")).toBeOnTheScreen();

    device.api.setUnreachable(true);
    await fireEvent.changeText(editor.getByLabelText("Something to do"), "Call the bank");
    await fireEvent.press(editor.getByRole("button", { name: "Save" }));
    expect(await editor.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(editor.getByLabelText("Something to do")).toHaveDisplayValue("Call the bank");

    device.api.setUnreachable(false);
    expect(await openTexts(device)).toEqual(["Call the insurer"]);
    await fireEvent.press(editor.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("checkbox", { name: "Call the bank" })).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says one is gone when it was deleted elsewhere before the edit was saved", async () => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);
    const editor = await startEditing("Call the insurer");
    await deleteElsewhere(device, "Call the insurer");

    await fireEvent.press(editor.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("That's no longer on the list.")).toBeOnTheScreen();
    expect(screen.queryByTestId("action-item-editor")).toBeNull();
    expect(screen.queryByText("Call the insurer")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Book the cabin" })).toBeOnTheScreen();
  });

  it("deletes one added by hand only once that's confirmed", async () => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);

    const kept = await askToDelete("Call the insurer");
    await fireEvent.press(kept.getByRole("button", { name: "Keep it" }));
    expect(await screen.findByRole("checkbox", { name: "Call the insurer" })).toBeOnTheScreen();
    expect(await openTexts(device)).toEqual(["Call the insurer", "Book the cabin"]);

    const question = await askToDelete("Call the insurer");
    expect(await openTexts(device)).toEqual(["Call the insurer", "Book the cabin"]);
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findByText("1 to do")).toBeOnTheScreen();
    expect(screen.queryByText(/Call the insurer/)).toBeNull();
    expect(await openTexts(device)).toEqual(["Book the cabin"]);
  });

  it("offers keeping one before deleting it", async () => {
    await openList(await deviceWithActionItems("Call the insurer"));

    const question = await askToDelete("Call the insurer");

    expectAnswersInOrder(question, ["Keep it", "Delete it"]);
  });

  it("ignores a confirmation in the first second of each question, so a double tap deletes nothing", async () => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);
    await askToDelete("Call the insurer");

    const question = await openDeleteQuestion("Book the cabin");
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));
    expect(await openTexts(device)).toEqual(["Call the insurer", "Book the cabin"]);
    expect(question.getByRole("button", { name: "Delete it" })).toBeEnabled();

    aSecondPasses();
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));
    expect(await screen.findByText("1 to do")).toBeOnTheScreen();
    expect(await openTexts(device)).toEqual(["Call the insurer"]);
  });

  it("holds back Edit and Delete on the others while one is being edited, but not ticking", async () => {
    await openList(await deviceWithActionItems("Call the insurer", "Book the cabin"));
    const others = () => ["Edit “Book the cabin”", "Delete “Book the cabin”"].map((name) => screen.getByRole("button", { name }));

    const editor = await startEditing("Call the insurer");
    for (const button of others()) expect(button).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Book the cabin" })).toBeEnabled();

    await fireEvent.press(editor.getByRole("button", { name: "Cancel" }));
    for (const button of others()) expect(button).toBeEnabled();

    await askToDelete("Call the insurer");
    for (const button of others()) expect(button).toBeEnabled();
  });

  it("deletes one just marked done, leaving nothing of it to export", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    await fireEvent.press(await screen.findByRole("checkbox", { name: "Call the insurer" }));
    await screen.findByRole("button", { name: "Undo “Call the insurer”" });
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();

    const question = await askToDelete("Call the insurer");
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findAllByText("Nothing to do right now.")).toHaveLength(2);
    const exported = await device.api.exportHousehold(device.sessionToken);
    expect(exported.ok && exported.value.sections["actionItems"]).toEqual({ addedByHand: [], done: [], chosenOwners: [] });
  });

  it("says beside the question when Lovekeep can't be reached to delete one, which stays", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const question = await askToDelete("Call the insurer");

    device.api.setUnreachable(true);
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));
    expect(await question.findByText(UNREACHABLE)).toBeOnTheScreen();

    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));
    expect(await screen.findByRole("checkbox", { name: "Call the insurer" })).toBeOnTheScreen();
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  it("takes one already deleted elsewhere off the list without complaint", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const question = await askToDelete("Call the insurer");
    await deleteElsewhere(device, "Call the insurer");

    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findAllByText("Nothing to do right now.")).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["an edit", "Edit", "action-item-editor", "Cancel"],
    ["a delete question", "Delete", "delete-action-item", "Keep it"],
  ])("says a tick failed at the top, not beside %s open on another, until that closes", async (_, open, testId, close) => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);
    await fireEvent.press(await screen.findByRole("button", { name: `${open} “Call the insurer”` }));
    const change = within(await screen.findByTestId(testId));
    device.api.setUnreachable(true);

    await fireEvent.press(screen.getByRole("checkbox", { name: "Book the cabin" }));
    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(change.queryByText(UNREACHABLE)).toBeNull();

    await fireEvent.press(change.getByRole("button", { name: close }));
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  it.each(["Edit", "Delete"])("clears a problem at the top on %s", async (open) => {
    await openList(await deviceWithActionItems("Call the insurer"));
    await screen.findByText("Call the insurer");
    await addFor("Sam", "");
    await screen.findByText("Write what there is to do first.");

    await fireEvent.press(screen.getByRole("button", { name: `${open} “Call the insurer”` }));

    expect(screen.queryByText("Write what there is to do first.")).toBeNull();
  });

  it.each([
    ["Edit", "action-item-editor"],
    ["Delete", "delete-action-item"],
  ])("closes a delete question, and clears its failure, on %s for another", async (open, testId) => {
    const device = await deviceWithActionItems("Call the insurer", "Book the cabin");
    await openList(device);
    const question = await askToDelete("Call the insurer");
    device.api.setUnreachable(true);
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));
    await question.findByText(UNREACHABLE);

    await fireEvent.press(screen.getByRole("button", { name: `${open} “Book the cabin”` }));

    expect(within(screen.getByTestId(testId)).getByText(/Book the cabin/)).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Call the insurer" })).toBeOnTheScreen();
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  it.each([
    ["an edit", "Edit “Call the insurer”", "Save"],
    ["a delete", "Delete “Call the insurer”", "Delete it"],
  ])("leaves for onboarding when %s finds Lovekeep no longer accepts the session", async (_, open, confirm) => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    await fireEvent.press(await screen.findByRole("button", { name: open }));
    aSecondPasses();
    device.api.endSession(device.sessionToken);

    await fireEvent.press(await screen.findByRole("button", { name: confirm }));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("says what's wrong with what was typed, and keeps the date picked", async () => {
    const device = await deviceWithActionItems();
    await openList(device);
    await screen.findAllByText("Nothing to do right now.");

    await fireEvent.press(screen.getByRole("button", { name: BY_WHEN }));
    await pickOnPhone(BY_WHEN, DECEMBER_11);
    await fireEvent.press(screen.getByRole("button", { name: "Add to the list" }));

    expect(await screen.findByText("Write what there is to do first.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: BY_WHEN })).toHaveAccessibilityValue({ text: "Friday, December 11, 2026" });
    expect(await openTexts(device)).toEqual([]);
  });

  it("keeps what was typed when Lovekeep can't be reached to add it", async () => {
    const device = await deviceWithActionItems();
    await openList(device);
    await screen.findAllByText("Nothing to do right now.");
    device.api.setUnreachable(true);

    await fireEvent.changeText(screen.getByLabelText("Something to do"), "Book the cabin");
    await fireEvent.press(screen.getByRole("button", { name: "Add to the list" }));

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByLabelText("Something to do")).toHaveDisplayValue("Book the cabin");
  });

  it("leaves an ActionItem as it was when Lovekeep can't be reached to mark it done or to undo that", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const tick = await screen.findByRole("checkbox", { name: "Call the insurer" });

    device.api.setUnreachable(true);
    await fireEvent.press(tick);
    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Call the insurer" })).not.toBeChecked();

    device.api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("checkbox", { name: "Call the insurer" }));
    const undo = await screen.findByRole("button", { name: "Undo “Call the insurer”" });
    expect(screen.queryByText(UNREACHABLE)).toBeNull();

    device.api.setUnreachable(true);
    await fireEvent.press(undo);
    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Call the insurer" })).toBeChecked();
  });

  it("can try loading again when Lovekeep can't be reached", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    device.api.setUnreachable(new Set(["listActionItems"]));
    await openList(device);

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Add to the list" })).toBeDisabled();
    device.api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Call the insurer")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Add to the list" })).toBeEnabled();
  });

  it("leaves for onboarding when choosing an owner finds Lovekeep no longer accepts the session", async () => {
    const device = await deviceWithAMeetingsActionItem();
    await openList(device);
    await screen.findByRole("header", { name: "No owner yet" });
    device.api.endSession(device.sessionToken);

    await fireEvent.press(ownerOption("Sam"));

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("leaves for onboarding when a tick finds Lovekeep no longer accepts the session", async () => {
    const device = await deviceWithActionItems("Call the insurer");
    await openList(device);
    const tick = await screen.findByRole("checkbox", { name: "Call the insurer" });
    device.api.endSession(device.sessionToken);

    await fireEvent.press(tick);

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("leaves for onboarding when opened after Lovekeep stopped accepting the session", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithActionItems();
    await renderApp({ api, sessionStore });
    const tile = await screen.findByRole("button", { name: HOME_TILES.actionItems });
    api.endSession(sessionToken);

    await fireEvent.press(tile);

    expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });
});

describe("ImportantDates", () => {
  const openImportantDates = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.importantDates }));
  };

  const datesKept = async (api: ReturnType<typeof apiKnowingAlex>, sessionToken: string) => {
    const listed = await api.listImportantDates(sessionToken);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.importantDates;
  };

  const titlesKept = async (api: ReturnType<typeof apiKnowingAlex>, sessionToken: string) =>
    (await datesKept(api, sessionToken)).map(({ title }) => title);

  const deviceWithMomsBirthday = async () => {
    const device = await signedInDevice({ withHousehold: true });
    await device.api.addImportantDate(device.sessionToken, { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 });
    return device;
  };

  const deviceWithAPassedDate = async () => {
    const device = await deviceWithMomsBirthday();
    await device.api.addImportantDate(device.sessionToken, { kind: "custom", title: "Moved in", month: 1, day: 9, leadTimeDays: 14, year: 2099 });
    return { ...device, clockAfterMovingIn: makeFakeClock(new Date("2100-01-01T15:00:00.000Z")) };
  };

  const fillIn = async (fields: { readonly title: string; readonly month: string; readonly day: string; readonly year?: string }) => {
    await fireEvent.changeText(screen.getByLabelText("Name"), fields.title);
    await fireEvent.press(screen.getByRole("radio", { name: fields.month }));
    await fireEvent.changeText(screen.getByLabelText("Day"), fields.day);
    if (fields.year !== undefined) await fireEvent.changeText(screen.getByLabelText(/^Year/), fields.year);
  };

  it.each(SCHEMES)("follows the phone into the %s theme, each date on the sand", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { api, sessionStore } = await deviceWithMomsBirthday();
      await renderApp({ api, sessionStore });
      await openImportantDates();

      expectInkOnGround(scheme, await screen.findByRole("header", { name: "Important dates" }));
      expect(backgroundsAround(await screen.findByText("Mom"))[0]).toBe(themes[scheme].colours.highlight);
    }));

  it("adds a birthday that comes round every year", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await openImportantDates();

    expect(await screen.findByText(/No important dates yet/)).toBeOnTheScreen();
    await fillIn({ title: "Mom", month: "March", day: "3" });
    await fireEvent.press(screen.getByRole("button", { name: "Add date" }));

    expect(await screen.findByText("Mom")).toBeOnTheScreen();
    expect(screen.getByText("Birthday · March 3, every year")).toBeOnTheScreen();
    expect(screen.getByText("Reminders 2 weeks before and on the day")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual(["Mom"]);
  });

  it("keeps the lead time chosen for a date's reminder", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));
    await fireEvent.press(screen.getByRole("radio", { name: "1 week before" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));

    expect(screen.getByRole("radio", { name: "1 week before" })).toBeSelected();
    expect((await datesKept(api, sessionToken)).map(({ leadTimeDays }) => leadTimeDays)).toEqual([7]);
  });

  it("says which years Lovekeep keeps", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fillIn({ title: "Great-grandpa", month: "May", day: "1", year: "1850" });
    await fireEvent.press(await screen.findByRole("button", { name: "Add date" }));

    expect(await screen.findByText("Enter a year from 1900 to 2200, with four digits, like 1987.")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual([]);
  });

  it("adds a custom date once it has its year", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fireEvent.press(await screen.findByRole("radio", { name: "Other date" }));
    await fillIn({ title: "Moving day", month: "January", day: "9" });
    await fireEvent.press(screen.getByRole("button", { name: "Add date" }));
    expect(await screen.findByText("A one-off date needs its year.")).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText(/^Year/), "2099");
    await fireEvent.press(screen.getByRole("button", { name: "Add date" }));

    expect(await screen.findByText("Important date · January 9, 2099")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual(["Moving day"]);
  });

  it("is told when the day doesn't exist in that month", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fillIn({ title: "Mom", month: "April", day: "31" });
    await fireEvent.press(await screen.findByRole("button", { name: "Add date" }));

    expect(await screen.findByText("Pick a month and a day that month has.")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual([]);
  });

  it("edits a date", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));
    await fireEvent.changeText(screen.getByLabelText("Name"), "Grandma");
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Grandma")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual(["Grandma"]);
  });

  const askToDelete = async (title: string) => {
    await fireEvent.press(await screen.findByRole("button", { name: `Delete “${title}”` }));
    const question = within(await screen.findByTestId("delete-important-date"));
    aSecondPasses();
    return question;
  };

  it("deletes a date only once that's confirmed", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();

    const question = await askToDelete("Mom");
    expect(question.getByText("Delete “Mom”? Its reminders stop, and you can't get it back.")).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual(["Mom"]);
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findByText(/No important dates yet/)).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual([]);
  });

  it("offers keeping a date before deleting it", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();

    const question = await askToDelete("Mom");
    expectAnswersInOrder(question, ["Keep it", "Delete it"]);
    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));

    expect(screen.getByRole("button", { name: "Delete “Mom”" })).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual(["Mom"]);
  });

  it("says once, beside the question, when Lovekeep can't be reached to delete a date, which stays", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();
    const question = await askToDelete("Mom");

    api.setUnreachable(new Set(["removeImportantDate"]));
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await question.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await titlesKept(api, sessionToken)).toEqual(["Mom"]);
  });

  it("asks about one date at a time, and ignores a double tap on the second question too", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await api.addImportantDate(sessionToken, { kind: "birthday", title: "Dad", month: 4, day: 3, leadTimeDays: 14 });
    await renderApp({ api, sessionStore });
    await openImportantDates();
    await askToDelete("Mom");

    await fireEvent.press(screen.getByRole("button", { name: "Delete “Dad”" }));
    const question = within(screen.getByTestId("delete-important-date"));
    expect(question.getByText(/^Delete “Dad”/)).toBeOnTheScreen();
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await titlesKept(api, sessionToken)).toEqual(["Mom", "Dad"]);
  });

  it("keeps a failed deletion beside its question while another date is edited", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await api.addImportantDate(sessionToken, { kind: "birthday", title: "Dad", month: 4, day: 3, leadTimeDays: 14 });
    await renderApp({ api, sessionStore });
    await openImportantDates();
    const question = await askToDelete("Mom");
    api.setUnreachable(new Set(["removeImportantDate"]));
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));
    const unreachable = "We couldn't reach Lovekeep. Please try again.";
    expect(await question.findByRole("alert")).toHaveTextContent(unreachable);

    await fireEvent.press(screen.getByRole("button", { name: "Edit “Dad”" }));
    expect(question.getByRole("alert")).toHaveTextContent(unreachable);
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));

    expect(question.getByRole("alert")).toHaveTextContent(unreachable);
  });

  it("leaves a failed add at the top when a date is kept", async () => {
    const { api, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();
    await fireEvent.press(await screen.findByRole("button", { name: "Add date" }));
    await screen.findByText("Give the date a name first.");

    const question = await askToDelete("Mom");
    await fireEvent.press(question.getByRole("button", { name: "Keep it" }));

    expect(screen.getByText("Give the date a name first.")).toBeOnTheScreen();
  });

  it("lists the soonest first, and marks a one-off date that has passed", async () => {
    const { api, sessionToken, sessionStore, clockAfterMovingIn } = await deviceWithAPassedDate();
    await api.addImportantDate(sessionToken, { kind: "anniversary", title: "Wedding", month: 12, day: 12, leadTimeDays: 14, year: 2019 });
    await renderApp({ api, sessionStore, clock: clockAfterMovingIn });
    await openImportantDates();

    await screen.findByText("Wedding");
    expect(screen.getAllByTestId("important-date-title").map((node) => node.props.children)).toEqual([
      "Mom",
      "Wedding",
      "Moved in",
    ]);
    expect(screen.getByText("Passed")).toBeOnTheScreen();
  });

  it.each(SCHEMES)("puts a passed date's status on a chip in the %s theme, and leaves a coming date's as text", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      const { colours } = themes[scheme];
      const { api, sessionStore, clockAfterMovingIn } = await deviceWithAPassedDate();
      await renderApp({ api, sessionStore, clock: clockAfterMovingIn });
      await openImportantDates();

      expect(backgroundsAround(await screen.findByText("Passed"))[0]).toBe(colours.fill);
      expect(backgroundsAround(screen.getByText("Reminders 2 weeks before and on the day"))[0]).toBe(colours.highlight);
    }));

  it("orders the list by the Household's date, not the phone's", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    await api.addImportantDate(sessionToken, { kind: "birthday", title: "Sam", month: 11, day: 21, leadTimeDays: 14 });
    await api.addImportantDate(sessionToken, { kind: "anniversary", title: "Wedding", month: 11, day: 20, leadTimeDays: 14, year: 2019 });
    const eveningOfNovember20InNewYork = new Date("2026-11-21T03:30:00.000Z");
    await renderApp({
      api,
      sessionStore,
      deviceTimeZone: () => "Pacific/Auckland",
      clock: makeFakeClock(eveningOfNovember20InNewYork),
    });
    await openImportantDates();

    await screen.findByText("Wedding");
    expect(screen.getAllByTestId("important-date-title").map((node) => node.props.children)).toEqual([
      "Wedding",
      "Sam",
    ]);
  });

  it("goes back to adding, and says so, when the date being edited was deleted", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();
    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));
    const [mom] = await datesKept(api, sessionToken);
    if (!mom) throw new Error("Mom's birthday wasn't kept");
    await api.removeImportantDate(sessionToken, mom.id);

    await fireEvent.press(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("That date was deleted, so it can't be changed.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Add date" })).toBeOnTheScreen();
  });

  it("deletes a date another Member already deleted without a problem", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();
    await screen.findByText("Mom");
    const [mom] = await datesKept(api, sessionToken);
    if (!mom) throw new Error("Mom's birthday wasn't kept");
    await api.removeImportantDate(sessionToken, mom.id);

    const question = await askToDelete("Mom");
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findByText(/No important dates yet/)).toBeOnTheScreen();
    expect(screen.queryByText("That date was deleted, so it can't be changed.")).toBeNull();
  });

  it("clears a problem on Edit and on Cancel", async () => {
    const { api, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();
    const dayProblem = "Pick a month and a day that month has.";

    await fillIn({ title: "Dad", month: "April", day: "31" });
    await fireEvent.press(await screen.findByRole("button", { name: "Add date" }));
    expect(await screen.findByText(dayProblem)).toBeOnTheScreen();
    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));
    expect(screen.queryByText(dayProblem)).toBeNull();

    await fillIn({ title: "Mom", month: "April", day: "31" });
    await fireEvent.press(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(dayProblem)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(dayProblem)).toBeNull();
  });

  it("goes back to adding when the date being edited is deleted from its row", async () => {
    const { api, sessionToken, sessionStore } = await deviceWithMomsBirthday();
    await renderApp({ api, sessionStore });
    await openImportantDates();

    await fireEvent.press(await screen.findByRole("button", { name: "Edit “Mom”" }));
    const question = await askToDelete("Mom");
    await fireEvent.press(question.getByRole("button", { name: "Delete it" }));

    expect(await screen.findByRole("button", { name: "Add date" })).toBeOnTheScreen();
    expect(await titlesKept(api, sessionToken)).toEqual([]);
  });

  it("can try loading the dates again when Lovekeep can't be reached", async () => {
    const { api, sessionStore } = await deviceWithMomsBirthday();
    api.setUnreachable(new Set(["listImportantDates"]));
    await renderApp({ api, sessionStore });
    await openImportantDates();

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Mom")).toBeOnTheScreen();
  });
});

describe("Home after a Meeting", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  const FROM_LAST_MEETING = { name: "From your last meeting" };
  const FIRST_EVENING = "2026-11-01T23:30:00.000Z";
  const NEXT_EVENING = "2026-11-08T23:30:00.000Z";
  const tryAgain = { name: "Try again Sunday, November 8, 2026 at 6:30 PM" };
  const whyItFailed = "Lovekeep couldn't make out the recording. It's kept, so you can try again.";

  const summaryDeciding = (...decisions: readonly string[]) => ({
    transcript: { segments: [] },
    decisions: decisions.map((text, n) => ({ id: DecisionId.parse(`3a000000-0000-4000-8000-00000000000${n}`), text })),
    actionItems: [],
    memories: [],
  });

  const householdDevice = async () => {
    let now = new Date(FIRST_EVENING);
    const device = await signedInDevice({ withHousehold: true, now: () => now });
    const holdMeeting = async (startedAt: string) => {
      now = new Date(startedAt);
      const started = await device.api.startMeeting(device.sessionToken);
      if (!started.ok) throw new Error(started.error);
      device.api.uploadMeeting("alex-apple-token", started.value.id);
      return started.value.id;
    };
    return { ...device, holdMeeting };
  };

  const deviceAfterAFailedMeeting = async () => {
    const device = await householdDevice();
    device.api.summarizeMeeting("alex-apple-token", await device.holdMeeting(FIRST_EVENING), summaryDeciding("Visit Asheville"));
    const failedId = await device.holdMeeting(NEXT_EVENING);
    device.api.failMeeting("alex-apple-token", failedId, "transcription-failed");
    return { ...device, failedId };
  };

  const leaveHomeAndComeBack = async () => {
    await act(() => router.push("/agenda"));
    await act(() => router.back());
  };

  const answeringLateAboutTheMeetings = (lovekeep: LovekeepApi) => {
    let holdsBackTheNext = false;
    let release = () => {};
    const api: LovekeepApi = {
      ...lovekeep,
      listPastMeetings: async (token, before) => {
        const answer = await lovekeep.listPastMeetings(token, before);
        if (holdsBackTheNext) {
          holdsBackTheNext = false;
          await new Promise<void>((released) => (release = released));
        }
        return answer;
      },
    };
    return { api, holdBackTheNextAnswer: () => (holdsBackTheNext = true), releaseIt: () => release() };
  };

  it("says nothing of a last Meeting before the first is recorded", async () => {
    await renderApp(await householdDevice());

    expect(await screen.findByText("No meeting scheduled yet")).toBeOnTheScreen();
    expect(screen.queryByRole("header", FROM_LAST_MEETING)).not.toBeOnTheScreen();
  });

  it("shows the day and the first Decisions of the last Meeting, and opens its Summary", async () => {
    const device = await householdDevice();
    const summary = summaryDeciding("Visit Asheville", "Swap school runs", "Keep Fridays free", "Repaint the hall");
    device.api.summarizeMeeting("alex-apple-token", await device.holdMeeting(FIRST_EVENING), summary);
    await renderApp(device);

    expect(await screen.findByText("Keep Fridays free")).toBeOnTheScreen();
    expect(screen.getByRole("header", FROM_LAST_MEETING)).toBeOnTheScreen();
    expect(screen.getByText("Sunday, November 1, 2026")).toBeOnTheScreen();
    expect(screen.getByText("Visit Asheville")).toBeOnTheScreen();
    expect(screen.queryByText("Repaint the hall")).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Read the summary" }));

    expect(await screen.findByRole("header", { name: "What you talked about" })).toBeOnTheScreen();
    expect(screen.getByText("Repaint the hall")).toBeOnTheScreen();
  });

  it.each(SCHEMES)("shows the Decisions in ink in the %s theme", (scheme) =>
    inThePhonesTheme(scheme, async () => {
      await renderApp(await deviceAfterAFailedMeeting());

      expect(await screen.findByText("Visit Asheville")).toHaveStyle({ color: themes[scheme].colours.ink });
      expectInkOnGround(scheme, screen.getByRole("header", FROM_LAST_MEETING));
    }));

  it("still opens the Summary when its Decisions can't be loaded, and shows them on coming back once they can", async () => {
    const device = await householdDevice();
    device.api.summarizeMeeting("alex-apple-token", await device.holdMeeting(FIRST_EVENING), summaryDeciding("Visit Asheville"));
    device.api.setUnreachable(new Set(["getSummary"]));
    await renderApp(device);
    expect(await screen.findByRole("button", { name: "Read the summary" })).toBeOnTheScreen();
    expect(screen.queryByText("No decisions this time.")).not.toBeOnTheScreen();

    device.api.setUnreachable(false);
    await leaveHomeAndComeBack();

    expect(await screen.findByText("Visit Asheville")).toBeOnTheScreen();
  });

  it("gives a failed Meeting's one reason above the last Decisions, and follows it to its Summary once tried again", async () => {
    jest.useFakeTimers();
    const device = await deviceAfterAFailedMeeting();
    await renderApp(device);
    expect(await screen.findByText(whyItFailed)).toBeOnTheScreen();
    expect(await screen.findByText("Visit Asheville")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", tryAgain));
    expect(await screen.findByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.queryByText(whyItFailed)).not.toBeOnTheScreen();
    device.api.summarizeMeeting("alex-apple-token", device.failedId, summaryDeciding("Swap school runs"));
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });

    expect(await screen.findByText("Swap school runs")).toBeOnTheScreen();
    expect(screen.getByText("Sunday, November 8, 2026")).toBeOnTheScreen();
    expect(screen.queryByText("Visit Asheville")).not.toBeOnTheScreen();
    expect(screen.queryByText("Lovekeep is working on it")).not.toBeOnTheScreen();
  });

  it("keeps the Meeting tried again when an older answer about the Meetings arrives after it", async () => {
    const device = await deviceAfterAFailedMeeting();
    const { api, holdBackTheNextAnswer, releaseIt } = answeringLateAboutTheMeetings(device.api);
    await renderApp({ ...device, api });
    await screen.findByRole("button", tryAgain);
    holdBackTheNextAnswer();
    await leaveHomeAndComeBack();

    await fireEvent.press(screen.getByRole("button", tryAgain));
    await screen.findByText("Lovekeep is working on it");
    await act(async () => releaseIt());

    expect(screen.getByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.queryByRole("button", tryAgain)).not.toBeOnTheScreen();
  });

  it("keeps the Summary a check found ready when an older answer about the Meetings arrives after it", async () => {
    jest.useFakeTimers();
    const device = await householdDevice();
    const meetingId = await device.holdMeeting(FIRST_EVENING);
    const { api, holdBackTheNextAnswer, releaseIt } = answeringLateAboutTheMeetings(device.api);
    await renderApp({ ...device, api });
    await screen.findByText("Lovekeep is working on it");
    holdBackTheNextAnswer();
    await leaveHomeAndComeBack();
    device.api.summarizeMeeting("alex-apple-token", meetingId, summaryDeciding("Visit Asheville"));
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    await screen.findByText("Visit Asheville");

    await act(async () => releaseIt());

    expect(screen.getByText("Visit Asheville")).toBeOnTheScreen();
    expect(screen.queryByText("Lovekeep is working on it")).not.toBeOnTheScreen();
  });

  it("says when Lovekeep can't be reached to try again, until the Member leaves Home", async () => {
    const device = await deviceAfterAFailedMeeting();
    await renderApp(device);
    await screen.findByRole("button", tryAgain);
    device.api.setUnreachable(new Set(["retryProcessing"]));

    await fireEvent.press(screen.getByRole("button", tryAgain));
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    await act(() => router.push("/agenda"));
    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.", { includeHiddenElements: true })).toBeNull();
    await act(() => router.back());

    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
    expect(screen.getByRole("button", tryAgain)).toBeOnTheScreen();
  });

  it("leaves out a refusal that arrives after the Member has left Home, still offering Try again", async () => {
    const device = await deviceAfterAFailedMeeting();
    await renderApp(device);
    await screen.findByRole("button", tryAgain);
    device.api.setUnreachable(new Set(["retryProcessing"]));
    const release = device.api.holdReplies("retryProcessing");
    await fireEvent.press(screen.getByRole("button", tryAgain));
    await act(() => router.push("/agenda"));

    release();
    await act(() => new Promise((settled) => realSetImmediate(settled)));
    await act(() => router.back());

    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
    expect(screen.getByRole("button", tryAgain)).toBeEnabled();
  });

  it("says a summarized Meeting decided nothing, and still opens its Summary", async () => {
    const device = await householdDevice();
    device.api.summarizeMeeting("alex-apple-token", await device.holdMeeting(FIRST_EVENING), summaryDeciding());
    await renderApp(device);

    expect(await screen.findByText("No decisions this time.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Read the summary" })).toBeOnTheScreen();
  });

  it("keeps what it shows when Lovekeep can't be reached on coming back", async () => {
    const device = await deviceAfterAFailedMeeting();
    await renderApp(device);
    await screen.findByText("Visit Asheville");

    device.api.setUnreachable(new Set(["listPastMeetings", "getSummary"]));
    await leaveHomeAndComeBack();

    expect(screen.getByText("Visit Asheville")).toBeOnTheScreen();
    expect(screen.getByText(whyItFailed)).toBeOnTheScreen();
  });

  const actionItemNumbered = (n: number, text: string, dueOn: string | null = null): ActionItemView => ({
    id: ActionItemId.parse(`2a000000-0000-4000-8000-00000000000${n}`),
    text,
    owner: null,
    dueOn,
  });

  const deviceWithActionItems = async (...actionItems: readonly ActionItemView[]) => {
    const device = await householdDevice();
    const summarizedId = await device.holdMeeting(FIRST_EVENING);
    device.api.summarizeMeeting("alex-apple-token", summarizedId, { ...summaryDeciding("Visit Asheville"), actionItems });
    return device;
  };

  const addForSam = async ({ api, sessionToken }: Awaited<ReturnType<typeof householdDevice>>, text: string) => {
    const household = await api.getHousehold(sessionToken);
    const sam = household.ok && household.value.members.find(({ name }) => name === "Sam");
    if (!sam) throw new Error("Sam wasn't set up");
    await api.addActionItem(sessionToken, { text, owner: sam.id, dueOn: "2026-11-06" });
  };

  const openTexts = async ({ api, sessionToken }: Awaited<ReturnType<typeof householdDevice>>) => {
    const listed = await api.listActionItems(sessionToken);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.actionItems.map(({ text }) => text);
  };

  it("shows the open ActionItems, whose they are and by when, with nothing to edit or delete", async () => {
    const device = await deviceWithActionItems(actionItemNumbered(1, "Look at cabins"));
    await addForSam(device, "Call the insurer");
    await renderApp(device);

    const samsItem = await screen.findByRole("checkbox", { name: "Call the insurer" });
    expect(samsItem).toHaveAccessibilityValue({ text: "Sam. by Friday, November 6" });
    expect(screen.getByRole("checkbox", { name: "Look at cabins" })).toHaveAccessibilityValue({ text: "No one yet" });
    expect(screen.getByText("2 to do")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /^(Edit|Delete) “/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "See the whole list" })).toBeNull();
  });

  it("names the speaker of an ActionItem with no owner yet, then the Member chosen, and leaves the choice to the whole list", async () => {
    const speaker = { kind: "speaker", speaker: "Speaker 2" } as const;
    const device = await deviceWithActionItems({ ...actionItemNumbered(1, "Look at cabins"), owner: speaker });
    await renderApp(device);

    const cabins = await screen.findByRole("checkbox", { name: "Look at cabins" });
    expect(cabins).toHaveAccessibilityValue({ text: "Speaker 2 in the meeting it came from" });
    expect(screen.queryByRole("radio", { name: /Look at cabins/ })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: HOME_TILES.actionItems }));
    await fireEvent.press(await screen.findByRole("radio", { name: "Sam “Look at cabins”" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Sam “Look at cabins”" })).toBeSelected());
    await act(() => router.back());

    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Look at cabins" })).toHaveAccessibilityValue({ text: "Sam" }));
  });

  it("shows no ActionItems before the first Meeting is recorded, not even one added by hand", async () => {
    const device = await householdDevice();
    await addForSam(device, "Call the insurer");
    await renderApp(device);

    expect(await screen.findByText("No meeting scheduled yet")).toBeOnTheScreen();
    expect(screen.queryByText("Call the insurer")).not.toBeOnTheScreen();
  });

  it("marks one done when ticked, offers to undo it, and drops it once the Member comes back", async () => {
    const device = await deviceWithActionItems(actionItemNumbered(1, "Look at cabins"), actionItemNumbered(2, "Call the insurer"));
    await renderApp(device);

    await fireEvent.press(await screen.findByRole("checkbox", { name: "Look at cabins" }));
    expect(await screen.findByText("1 to do")).toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Look at cabins" })).toBeChecked();
    expect(await openTexts(device)).toEqual(["Call the insurer"]);

    await fireEvent.press(screen.getByRole("button", { name: "Undo “Look at cabins”" }));
    expect(await screen.findByText("2 to do")).toBeOnTheScreen();
    expect(await openTexts(device)).toEqual(["Look at cabins", "Call the insurer"]);

    await fireEvent.press(screen.getByRole("checkbox", { name: "Look at cabins" }));
    await screen.findByText("1 to do");
    await leaveHomeAndComeBack();
    expect(screen.queryByText("Look at cabins")).not.toBeOnTheScreen();
    expect(screen.getByRole("checkbox", { name: "Call the insurer" })).not.toBeChecked();
  });

  it("keeps one ticked while the list was still loading again", async () => {
    const device = await deviceWithActionItems(actionItemNumbered(1, "Look at cabins"));
    let holdsBack = false;
    let release = () => {};
    const slowToListAgain: LovekeepApi = {
      ...device.api,
      listActionItems: async (token) => {
        const listed = await device.api.listActionItems(token);
        if (holdsBack) await new Promise<void>((released) => (release = released));
        return listed;
      },
    };
    await renderApp({ ...device, api: slowToListAgain });
    await screen.findByRole("checkbox", { name: "Look at cabins" });
    holdsBack = true;
    await leaveHomeAndComeBack();

    await fireEvent.press(screen.getByRole("checkbox", { name: "Look at cabins" }));
    await act(async () => release());

    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Look at cabins" })).toBeChecked());
    expect(await openTexts(device)).toEqual([]);
  });

  it("reads next meeting, add a Topic, last Meeting, ActionItems, tiles, then the Topics", async () => {
    await renderApp(await deviceWithActionItems(actionItemNumbered(1, "Look at cabins")));
    await screen.findByRole("checkbox", { name: "Look at cabins" });

    const landmarks = /^(No meeting scheduled yet|New topic|From your last meeting|Look at cabins|Agenda|Nothing to talk about yet.*)$/;
    expect(screen.getAllByText(landmarks).map((text) => text.props.children)).toEqual([
      "No meeting scheduled yet",
      "New topic",
      "From your last meeting",
      "Look at cabins",
      "Agenda",
      "Nothing to talk about yet. Add whatever's on your mind.",
    ]);
  });

  it("says when a tick can't reach Lovekeep, until the Member leaves Home", async () => {
    const device = await deviceWithActionItems(actionItemNumbered(1, "Look at cabins"));
    await renderApp(device);
    const checkbox = await screen.findByRole("checkbox", { name: "Look at cabins" });
    device.api.setUnreachable(new Set(["markActionItemDone"]));

    await fireEvent.press(checkbox);
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getByRole("checkbox", { name: "Look at cabins" })).not.toBeChecked();
    await leaveHomeAndComeBack();

    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  });

  it("says one ticked is no longer on the list when it was the last, until the Member leaves Home", async () => {
    const device = await deviceWithActionItems();
    await addForSam(device, "Call the insurer");
    await renderApp(device);
    const checkbox = await screen.findByRole("checkbox", { name: "Call the insurer" });
    const listed = await device.api.listActionItems(device.sessionToken);
    const gone = listed.ok ? listed.value.actionItems[0] : undefined;
    if (!gone) throw new Error("Sam's ActionItem isn't listed");
    await device.api.removeActionItem(device.sessionToken, gone.id);

    await fireEvent.press(checkbox);
    expect(await screen.findByText("That's no longer on the list.")).toBeOnTheScreen();
    expect(screen.queryByText("Call the insurer")).not.toBeOnTheScreen();
    await leaveHomeAndComeBack();

    expect(screen.queryByText("That's no longer on the list.")).not.toBeOnTheScreen();
  });

  it("brings back all of Home when the Member tries again after nothing could be loaded", async () => {
    const device = await deviceWithActionItems(actionItemNumbered(1, "Look at cabins"));
    device.api.setUnreachable(new Set(["listTopics", "listPastMeetings", "listActionItems", "getAgenda"]));
    await renderApp(device);
    const tryAgainForAll = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("header", FROM_LAST_MEETING)).not.toBeOnTheScreen();

    device.api.setUnreachable(false);
    await fireEvent.press(tryAgainForAll);

    expect(await screen.findByText("Visit Asheville")).toBeOnTheScreen();
    expect(await screen.findByRole("checkbox", { name: "Look at cabins" })).toBeOnTheScreen();
    expect(await screen.findByText("No meeting scheduled yet")).toBeOnTheScreen();
  });

  it("brings back the Decisions when the Member tries again after only the Summary and the Topics failed", async () => {
    const device = await deviceWithActionItems();
    device.api.setUnreachable(new Set(["listTopics", "getSummary"]));
    await renderApp(device);
    const tryAgainForAll = await screen.findByRole("button", { name: "Try again" });
    expect(await screen.findByRole("button", { name: "Read the summary" })).toBeOnTheScreen();
    expect(screen.queryByText("Visit Asheville")).not.toBeOnTheScreen();

    device.api.setUnreachable(false);
    await fireEvent.press(tryAgainForAll);

    expect(await screen.findByText("Visit Asheville")).toBeOnTheScreen();
  });

  it("shows the five due soonest, and opens the whole list for the rest", async () => {
    const dueOnDay = (day: number) => actionItemNumbered(day, `Due on day ${day}`, `2026-11-0${day}`);
    await renderApp(await deviceWithActionItems(...[6, 5, 4, 3, 2, 1].map(dueOnDay)));

    expect(await screen.findByRole("checkbox", { name: "Due on day 5" })).toBeOnTheScreen();
    expect(screen.queryByText("Due on day 6")).not.toBeOnTheScreen();
    expect(screen.getByText("6 to do")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "See the whole list" }));

    expect(await screen.findByText("Due on day 6")).toBeOnTheScreen();
  });

  it("shows what a Meeting gave each Member to do as soon as its Summary is ready", async () => {
    jest.useFakeTimers();
    const device = await householdDevice();
    const meetingId = await device.holdMeeting(FIRST_EVENING);
    await renderApp(device);
    await screen.findByText("Lovekeep is working on it");
    const actionItems = [actionItemNumbered(1, "Look at cabins")];
    device.api.summarizeMeeting("alex-apple-token", meetingId, { ...summaryDeciding("Visit Asheville"), actionItems });

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });

    expect(await screen.findByText("Visit Asheville")).toBeOnTheScreen();
    expect(await screen.findByRole("checkbox", { name: "Look at cabins" })).not.toBeChecked();
  });
});

describe("past Meetings", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  const openPastMeetings = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.pastMeetings }));
  };

  const deviceAfterTwoMeetings = async () => {
    let now = new Date("2026-11-01T23:30:00.000Z");
    const device = await signedInDevice({ withHousehold: true, now: () => now });
    const startMeeting = async () => {
      const started = await device.api.startMeeting(device.sessionToken);
      if (!started.ok) throw new Error(started.error);
      return started.value.id;
    };
    const first = await startMeeting();
    device.api.uploadMeeting("alex-apple-token", first);
    device.api.summarizeMeeting("alex-apple-token", first, {
      transcript: { segments: [] },
      decisions: [],
      actionItems: [],
      memories: [],
    });
    now = new Date("2026-11-08T23:30:00.000Z");
    device.api.uploadMeeting("alex-apple-token", await startMeeting());
    now = new Date("2026-11-15T23:30:00.000Z");
    await startMeeting();
    return device;
  };

  it("lists each one by when it started, newest first, with its status, leaving out the one in progress", async () => {
    const { api, sessionStore } = await deviceAfterTwoMeetings();
    await renderApp({ api, sessionStore });

    await openPastMeetings();

    expect(await screen.findByRole("header", { name: "Past meetings" })).toBeOnTheScreen();
    expect(screen.getAllByText(/, 2026 at /).map((day) => day.props.children)).toEqual([
      "Sunday, November 8, 2026 at 6:30 PM",
      "Sunday, November 1, 2026 at 6:30 PM",
    ]);
    expect(screen.getByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.getByText("Summary ready")).toBeOnTheScreen();
    expect(screen.queryByText(/^Sunday, November 15, 2026/)).not.toBeOnTheScreen();
  });

  it("tells two Meetings on the same day apart by the time each started", async () => {
    let now = new Date("2026-11-01T14:05:00.000Z");
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true, now: () => now });
    for (const startedAt of ["2026-11-01T14:05:00.000Z", "2026-11-01T23:30:00.000Z"]) {
      now = new Date(startedAt);
      const started = await api.startMeeting(sessionToken);
      if (!started.ok) throw new Error(started.error);
      api.uploadMeeting("alex-apple-token", started.value.id);
    }
    await renderApp({ api, sessionStore });

    await openPastMeetings();

    expect(await screen.findByText("Sunday, November 1, 2026 at 6:30 PM")).toBeOnTheScreen();
    expect(screen.getByText("Sunday, November 1, 2026 at 9:05 AM")).toBeOnTheScreen();
  });

  it("says there are none before the first Meeting is recorded", async () => {
    const { api, sessionStore } = await signedInDevice({ withHousehold: true });
    await renderApp({ api, sessionStore });

    await openPastMeetings();

    expect(
      await screen.findByText("No past meetings yet. Once you've recorded a meeting, it's listed here."),
    ).toBeOnTheScreen();
  });

  it("shows earlier Meetings a page at a time, and says when Lovekeep can't be reached for them", async () => {
    let now = new Date("2026-10-01T23:30:00.000Z");
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true, now: () => now });
    for (let held = 0; held <= PAST_MEETINGS_PAGE_SIZE; held += 1) {
      const started = await api.startMeeting(sessionToken);
      if (!started.ok) throw new Error(started.error);
      api.uploadMeeting("alex-apple-token", started.value.id);
      now = new Date(now.getTime() + 24 * 60 * 60_000);
    }
    await renderApp({ api, sessionStore });
    await openPastMeetings();
    await screen.findByText("Wednesday, October 21, 2026 at 7:30 PM");
    expect(screen.queryByText("Thursday, October 1, 2026 at 7:30 PM")).not.toBeOnTheScreen();

    api.setUnreachable(new Set(["listPastMeetings"]));
    await fireEvent.press(screen.getByRole("button", { name: "Show earlier meetings" }));
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Show earlier meetings" }));

    expect(await screen.findByText("Thursday, October 1, 2026 at 7:30 PM")).toBeOnTheScreen();
    expect(screen.getByText("Wednesday, October 21, 2026 at 7:30 PM")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Show earlier meetings" })).not.toBeOnTheScreen();
    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
  });

  const deviceWithFailedMeeting = async (reason: ProcessingFailureReason) => {
    const device = await signedInDevice({ withHousehold: true, now: () => new Date("2026-11-01T23:30:00.000Z") });
    const started = await device.api.startMeeting(device.sessionToken);
    if (!started.ok) throw new Error(started.error);
    device.api.uploadMeeting("alex-apple-token", started.value.id);
    device.api.failMeeting("alex-apple-token", started.value.id, reason);
    return { ...device, meetingId: started.value.id };
  };
  const tryAgainFailedMeeting = { name: "Try again Sunday, November 1, 2026 at 6:30 PM" };

  it("gives one reason a Meeting failed, and takes it back for processing when a Member tries again", async () => {
    const { api, sessionStore } = await deviceWithFailedMeeting("transcription-failed");
    await renderApp({ api, sessionStore });

    await openPastMeetings();
    expect(
      await screen.findByText("Lovekeep couldn't make out the recording. It's kept, so you can try again."),
    ).toBeOnTheScreen();
    expect(screen.queryByText("Lovekeep couldn't write the summary")).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", tryAgainFailedMeeting));

    expect(await screen.findByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.queryByRole("button", tryAgainFailedMeeting)).not.toBeOnTheScreen();
  });

  const afterSeconds = (seconds: number) =>
    act(async () => {
      jest.advanceTimersByTime(seconds * 1000);
    });

  const followingARetriedMeeting = async () => {
    jest.useFakeTimers();
    const device = await deviceWithFailedMeeting("transcription-failed");
    await renderApp(device);
    await openPastMeetings();
    await fireEvent.press(await screen.findByRole("button", tryAgainFailedMeeting));
    await screen.findByText("Lovekeep is working on it");
    return device;
  };

  it("shows how a retried Meeting turned out without leaving the screen, and offers Try again if it failed again", async () => {
    const { api, meetingId } = await followingARetriedMeeting();

    api.failMeeting("alex-apple-token", meetingId, "analysis-failed");
    await afterSeconds(3);

    expect(
      screen.getByText("Lovekeep couldn't write up what you said. The recording is kept, so you can try again."),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", tryAgainFailedMeeting)).toBeOnTheScreen();
  });

  it("shows the Summary is ready without leaving the screen, after a check that couldn't reach Lovekeep", async () => {
    const { api, meetingId } = await followingARetriedMeeting();
    api.summarizeMeeting("alex-apple-token", meetingId, {
      transcript: { segments: [] },
      decisions: [],
      actionItems: [],
      memories: [],
    });

    api.setUnreachable(new Set(["getMeeting"]));
    await afterSeconds(3);
    expect(screen.getByText("Lovekeep is working on it")).toBeOnTheScreen();
    api.setUnreachable(false);
    await afterSeconds(5);
    expect(screen.getByText("Lovekeep is working on it")).toBeOnTheScreen();
    await afterSeconds(1);

    expect(screen.getByRole("button", { name: /Summary ready/ })).toBeOnTheScreen();
  });

  it("checks 3 seconds after a Member comes back to the screen, however long the wait had grown", async () => {
    const { api, meetingId } = await followingARetriedMeeting();
    for (const unchangedAfter of [3, 6, 12]) await afterSeconds(unchangedAfter);

    await act(() => router.push("/agenda"));
    await act(() => router.back());
    api.failMeeting("alex-apple-token", meetingId, "analysis-failed");
    await afterSeconds(3);

    expect(screen.getByRole("button", tryAgainFailedMeeting)).toBeOnTheScreen();
  });

  it("keeps how a Meeting turned out when that's learned while earlier Meetings load", async () => {
    jest.useFakeTimers();
    let now = new Date("2026-10-01T23:30:00.000Z");
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true, now: () => now });
    let newest: MeetingId | undefined;
    for (let held = 0; held <= PAST_MEETINGS_PAGE_SIZE; held += 1) {
      const started = await api.startMeeting(sessionToken);
      if (!started.ok) throw new Error(started.error);
      newest = started.value.id;
      api.uploadMeeting("alex-apple-token", newest);
      now = new Date(now.getTime() + 24 * 60 * 60_000);
    }
    if (!newest) throw new Error("No Meeting was held");
    let answerWithEarlier = () => {};
    const earlierAnswered = new Promise<void>((answer) => {
      answerWithEarlier = answer;
    });
    const earlierHeldBack: LovekeepApi = {
      ...api,
      listPastMeetings: async (token, before) => {
        if (before !== undefined) await earlierAnswered;
        return api.listPastMeetings(token, before);
      },
    };
    await renderApp({ api: earlierHeldBack, sessionStore });
    await openPastMeetings();
    await fireEvent.press(await screen.findByRole("button", { name: "Show earlier meetings" }));

    api.failMeeting("alex-apple-token", newest, "transcription-failed");
    await afterSeconds(3);
    await act(async () => answerWithEarlier());

    expect(await screen.findByText("Thursday, October 1, 2026 at 7:30 PM")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again Wednesday, October 21, 2026 at 7:30 PM" })).toBeOnTheScreen();
  });

  it("keeps each Meeting retried when Members try two again at once", async () => {
    let now = new Date("2026-11-01T23:30:00.000Z");
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true, now: () => now });
    for (const day of ["2026-11-01T23:30:00.000Z", "2026-11-08T23:30:00.000Z"]) {
      now = new Date(day);
      const started = await api.startMeeting(sessionToken);
      if (!started.ok) throw new Error(started.error);
      api.uploadMeeting("alex-apple-token", started.value.id);
      api.failMeeting("alex-apple-token", started.value.id, "transcription-failed");
    }
    let answerTheFirstRetry = () => {};
    const firstRetryAnswered = new Promise<void>((answer) => {
      answerTheFirstRetry = answer;
    });
    let retries = 0;
    const firstRetryHeldBack: LovekeepApi = {
      ...api,
      retryProcessing: async (token, meetingId) => {
        retries += 1;
        if (retries === 1) await firstRetryAnswered;
        return api.retryProcessing(token, meetingId);
      },
    };
    await renderApp({ api: firstRetryHeldBack, sessionStore });
    await openPastMeetings();
    const first = await screen.findByRole("button", { name: "Try again Sunday, November 1, 2026 at 6:30 PM" });
    const second = screen.getByRole("button", { name: "Try again Sunday, November 8, 2026 at 6:30 PM" });

    await act(async () => {
      const firstPress = fireEvent.press(first);
      await fireEvent.press(second);
      answerTheFirstRetry();
      await firstPress;
    });

    expect(screen.getAllByText("Lovekeep is working on it")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Try again/ })).not.toBeOnTheScreen();
  });

  it("shows the Meeting as it now is when it was summarized while Try again was showing", async () => {
    const { api, sessionStore, meetingId } = await deviceWithFailedMeeting("transcription-failed");
    await renderApp({ api, sessionStore });
    await openPastMeetings();
    const tryAgain = await screen.findByRole("button", tryAgainFailedMeeting);
    api.summarizeMeeting("alex-apple-token", meetingId, {
      transcript: { segments: [] },
      decisions: [],
      actionItems: [],
      memories: [],
    });

    await fireEvent.press(tryAgain);

    expect(await screen.findByText("Summary ready")).toBeOnTheScreen();
    expect(screen.queryByRole("button", tryAgainFailedMeeting)).not.toBeOnTheScreen();
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  });

  it("stops offering Try again once Lovekeep has tried the Meeting as many times as it may", async () => {
    const { api, sessionStore, meetingId } = await deviceWithFailedMeeting("transcription-failed");
    for (let failed = 1; failed < MAX_PROCESSING_ATTEMPTS; failed += 1) {
      api.failMeeting("alex-apple-token", meetingId, "transcription-failed");
    }
    await renderApp({ api, sessionStore });
    await openPastMeetings();

    await fireEvent.press(await screen.findByRole("button", tryAgainFailedMeeting));

    expect(
      await screen.findByText("Lovekeep has tried this one as many times as it can. This doesn't count against your next meeting."),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Lovekeep couldn't make out the recording/)).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", tryAgainFailedMeeting)).not.toBeOnTheScreen();
  });

  it("says when Lovekeep can't be reached to try again, keeping Try again in place", async () => {
    const { api, sessionStore } = await deviceWithFailedMeeting("transcription-unavailable");
    await renderApp({ api, sessionStore });
    await openPastMeetings();
    api.setUnreachable(new Set(["retryProcessing"]));

    await fireEvent.press(await screen.findByRole("button", tryAgainFailedMeeting));

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByRole("button", tryAgainFailedMeeting)).toBeOnTheScreen();
  });

  it.each([
    ["audio-missing", "The recording didn't reach Lovekeep, so there's nothing to try again."],
    ["too-many-attempts", "Lovekeep tried several times and couldn't finish this one. This doesn't count against your next meeting."],
  ] as const)("says why a Meeting failed as %s, offering no Try again", async (reason, why) => {
    const { api, sessionStore } = await deviceWithFailedMeeting(reason);
    await renderApp({ api, sessionStore });

    await openPastMeetings();

    expect(await screen.findByText(why)).toBeOnTheScreen();
    expect(screen.queryByRole("button", tryAgainFailedMeeting)).not.toBeOnTheScreen();
  });

  it("offers a retry when they can't be loaded, then lists them once Lovekeep answers", async () => {
    const { api, sessionStore } = await deviceAfterTwoMeetings();
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["listPastMeetings"]));

    await openPastMeetings();
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Sunday, November 8, 2026 at 6:30 PM")).toBeOnTheScreen();
    expect(screen.queryByText("We couldn't reach Lovekeep. Please try again.")).not.toBeOnTheScreen();
  });
});

describe("a Meeting's Summary", () => {
  const idNumbered = (n: number) => `1a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  const deviceWithASummary = async () => {
    const device = await signedInDevice({ withHousehold: true });
    const household = await device.api.getHousehold(device.sessionToken);
    const sam = household.ok ? household.value.members[1] : undefined;
    if (!sam) throw new Error("Sam wasn't set up");
    const started = await device.api.startMeeting(device.sessionToken);
    if (!started.ok) throw new Error(started.error);
    const meetingId = started.value.id;
    device.api.uploadMeeting("alex-apple-token", meetingId);
    const decision = DecisionId.parse(idNumbered(1));
    const [samsItem, speakersItem, nobodysItem] = [2, 3, 4].map((n) => ActionItemId.parse(idNumbered(n)));
    const memory = MemoryId.parse(idNumbered(5));
    if (!samsItem || !speakersItem || !nobodysItem) throw new Error("An ActionItem id is missing");
    device.api.summarizeMeeting("alex-apple-token", meetingId, {
      transcript: {
        segments: [
          { speaker: "Speaker 1", text: "Shall we go to Asheville in the spring?" },
          { speaker: "Speaker 2", text: "Yes, and I'll look at cabins." },
        ],
      },
      decisions: [{ id: decision, text: "Visit Asheville in the spring" }],
      actionItems: [
        { id: samsItem, text: "Look at cabins", owner: { kind: "member", memberId: sam.id }, dueOn: "2026-12-11" },
        { id: speakersItem, text: "Call the insurer", owner: { kind: "speaker", speaker: "Speaker 1" }, dueOn: null },
        { id: nobodysItem, text: "Book the dog sitter", owner: null, dueOn: null },
      ],
      memories: [{ id: memory, text: "Wants to visit Asheville", kind: "intention" }],
    });
    return { ...device, meetingId };
  };

  const openTheSummary = async () => {
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.pastMeetings }));
    await fireEvent.press(await screen.findByRole("button", { name: /Summary ready/ }));
  };

  it("shows what was decided, who's doing what and what's worth remembering, from the Meeting's row", async () => {
    const { api, sessionStore } = await deviceWithASummary();
    await renderApp({ api, sessionStore });

    await openTheSummary();

    expect(await screen.findByRole("header", { name: "What you talked about" })).toBeOnTheScreen();
    expect(screen.getByText("Sunday, November 1, 2026")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "You decided" })).toBeOnTheScreen();
    expect(screen.getByText("Visit Asheville in the spring")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Who's doing what" })).toBeOnTheScreen();
    expect(screen.getByText("Look at cabins")).toBeOnTheScreen();
    expect(screen.getByText("Sam")).toBeOnTheScreen();
    expect(screen.queryByRole("image", { name: "Sam" })).toBeNull();
    expect(screen.getByText("by Friday, December 11")).toBeOnTheScreen();
    expect(screen.getByText("Speaker 1 in the meeting")).toBeOnTheScreen();
    expect(screen.getByText("No one yet")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Worth remembering" })).toBeOnTheScreen();
    expect(screen.getByText("Wants to visit Asheville")).toBeOnTheScreen();
  });

  it("shows who was chosen on Who's doing what in place of the speaker", async () => {
    const { api, sessionStore } = await deviceWithASummary();
    await renderApp({ api, sessionStore });
    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.actionItems }));
    await fireEvent.press(await screen.findByRole("radio", { name: "Alex “Call the insurer”" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Alex “Call the insurer”" })).toBeSelected());
    await act(() => router.back());

    await openTheSummary();

    expect(await screen.findByText("Call the insurer")).toBeOnTheScreen();
    expect(screen.getByText("Alex")).toBeOnTheScreen();
    expect(screen.queryByText("Speaker 1 in the meeting")).toBeNull();
  });

  it("opens the full Transcript, each part under its speaker", async () => {
    const { api, sessionStore } = await deviceWithASummary();
    await renderApp({ api, sessionStore });
    await openTheSummary();

    await fireEvent.press(await screen.findByRole("button", { name: "Read the transcript" }));

    expect(await screen.findByRole("header", { name: "Transcript" })).toBeOnTheScreen();
    expect(screen.getByText("Speaker 1")).toBeOnTheScreen();
    expect(screen.getByText("Shall we go to Asheville in the spring?")).toBeOnTheScreen();
    expect(screen.getByText("Yes, and I'll look at cabins.")).toBeOnTheScreen();
  });

  it("offers a retry when it can't be loaded, then shows it once Lovekeep answers", async () => {
    const { api, sessionStore } = await deviceWithASummary();
    await renderApp({ api, sessionStore });
    api.setUnreachable(new Set(["getSummary"]));

    await openTheSummary();
    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    api.setUnreachable(false);
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Visit Asheville in the spring")).toBeOnTheScreen();
  });

  it("opens only from a summarized Meeting's row", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    api.uploadMeeting("alex-apple-token", started.value.id);
    await renderApp({ api, sessionStore });

    await fireEvent.press(await screen.findByRole("button", { name: HOME_TILES.pastMeetings }));

    expect(await screen.findByText("Lovekeep is working on it")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Lovekeep is working on it/ })).not.toBeOnTheScreen();
  });

  it("opens the Summary a tapped summary-ready push names, once the session is ready", async () => {
    const { api, sessionStore, meetingId } = await deviceWithASummary();
    const taps = makeFakeNotificationTaps();
    taps.tap({ opens: { kind: "summary", meetingId } });

    await renderApp({ api, sessionStore, useLastNotificationTap: taps.useLastTap });

    expect(await screen.findByText("Visit Asheville in the spring")).toBeOnTheScreen();
  });

  it("stays where it is for a tapped push that opens nothing", async () => {
    const { api, sessionStore } = await deviceWithASummary();
    const taps = makeFakeNotificationTaps();
    await renderApp({ api, sessionStore, useLastNotificationTap: taps.useLastTap });
    await screen.findByRole("button", { name: HOME_TILES.pastMeetings });

    await act(() => taps.tap({ opens: { kind: "settings" } }));

    expect(screen.getByRole("button", { name: HOME_TILES.pastMeetings })).toBeOnTheScreen();
  });

  it("says it can't show a Summary when its link names a Meeting Lovekeep hasn't summarized", async () => {
    const { api, sessionToken, sessionStore } = await signedInDevice({ withHousehold: true });
    const started = await api.startMeeting(sessionToken);
    if (!started.ok) throw new Error(started.error);
    await renderApp({ api, sessionStore });
    await screen.findByRole("button", { name: HOME_TILES.pastMeetings });

    await act(() => router.push({ pathname: "/summary", params: { meeting: started.value.id } }));

    expect(
      await screen.findByText(
        "Lovekeep can't show this summary. It may not be written yet, or the meeting may be gone. Past meetings lists every meeting Lovekeep has.",
      ),
    ).toBeOnTheScreen();
  });
});
