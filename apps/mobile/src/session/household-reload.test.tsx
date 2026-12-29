import { err, ok } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import type { FakeDepsOverrides } from "../fake-deps";
import { makeFakeExportSharer } from "../household-data/fake-export-sharer";
import { initI18n } from "../i18n";
import { makeFakePushRegistration } from "../push/fake-push-registration";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexMakesACode, alexsPhone, alexWithSamNotYetJoined, bothJoined, householdThatCanGo, samJoins, signedIn, type Couple } from "../test-support/couple";
import { press, secondsPass } from "../test-support/on-screen";
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

const samGivesTheirNameAndEmail = async ({ api, sam }: Couple, name: string) => {
  const household = await api.getHousehold(sam);
  if (!household.ok) throw new Error(household.error);
  const members = household.value.members.flatMap(({ id, you }) => (you ? [{ id, name, email: "sam@example.com" }] : []));
  await api.updateHousehold(sam, { members });
};

describe("what the other phone changed", () => {
  it("shows a new name and email on coming back to Lovekeep", async () => {
    const couple = await bothJoined();
    const { backToLovekeep } = await alexsPhone(couple);

    await samGivesTheirNameAndEmail(couple, "Sammy");
    await backToLovekeep();

    expect(await screen.findByText("Welcome, Alex & Sammy")).toBeOnTheScreen();
    await press("Edit names");
    expect(await screen.findByLabelText("Your partner's name")).toHaveDisplayValue("Sammy");
    expect(screen.getByLabelText(/^Your partner's email/)).toHaveDisplayValue("sam@example.com");
  });

  it("shows a new name on coming back to Home from another screen", async () => {
    const couple = await bothJoined();
    await alexsPhone(couple);
    await press("Agenda");
    await samGivesTheirNameAndEmail(couple, "Sammy");

    await press("Back");

    expect(await screen.findByText("Welcome, Alex & Sammy")).toBeOnTheScreen();
  });

  it("shows who will get the Calendar invite when the schedule opens and on coming back to it", async () => {
    const couple = await bothJoined();
    const { backToLovekeep } = await alexsPhone(couple);

    await samGivesTheirNameAndEmail(couple, "Sammy");
    await press("Schedule");
    expect(await screen.findByText(/^Pick when you'll meet\. Sammy will get a calendar invite/)).toBeOnTheScreen();
    await samGivesTheirNameAndEmail(couple, "Sam");
    await backToLovekeep();

    expect(await screen.findByText(/^Pick when you'll meet\. Sam will get a calendar invite/)).toBeOnTheScreen();
  });

  it("names everyone sent the Calendar invite, even by an email this phone hasn't seen yet", async () => {
    const couple = await bothJoined();
    const { api, alex } = couple;
    const alexs = await api.getHousehold(alex);
    if (!alexs.ok) throw new Error(alexs.error);
    const members = alexs.value.members.flatMap(({ id, you }) => (you ? [{ id, email: "alex@example.com" }] : []));
    await api.updateHousehold(alex, { members });
    await alexsPhone(couple);
    await press("Schedule");
    expect(await screen.findByText(/Lovekeep doesn't have an email for Sam/)).toBeOnTheScreen();

    await samGivesTheirNameAndEmail(couple, "Sam");
    await press("Save schedule");

    expect(await screen.findByText("Calendar invite sent to you and Sam.")).toBeOnTheScreen();
  });

  it("stops offering the invite on Home once the partner was let in from the inviter's other phone", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    expect(await screen.findByRole("button", { name: "Invite your partner" })).toBeOnTheScreen();

    await samJoins(couple, await alexMakesACode(couple));
    await backToLovekeep();

    expect(screen.queryByRole("button", { name: "Invite your partner" })).not.toBeOnTheScreen();
  });

  it("says the partner has joined on an invite screen that had no code, once let in from the other phone", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    await press("Invite your partner");
    await screen.findByRole("button", { name: "Get a code" });

    await samJoins(couple, await alexMakesACode(couple));
    await backToLovekeep();

    expect(await screen.findByText(/^Sam has joined/)).toBeOnTheScreen();
  });
});

describe("a Household reload nobody asked for", () => {
  it("doesn't happen on Home's first focus, straight after launch loaded the Household", async () => {
    const couple = await bothJoined();
    const getHousehold: typeof couple.api.getHousehold = async (token) => {
      const answer = await couple.api.getHousehold(token);
      await samGivesTheirNameAndEmail(couple, "Sammy");
      return answer;
    };

    const { backToLovekeep } = await alexsPhone(couple, { api: { ...couple.api, getHousehold } });
    await secondsPass(1);
    expect(screen.getByText("Welcome, Alex & Sam")).toBeOnTheScreen();

    await backToLovekeep();
    expect(await screen.findByText("Welcome, Alex & Sammy")).toBeOnTheScreen();
  });

  it("shows the newer name when an earlier reload is still under way", async () => {
    const couple = await bothJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    const earlierAnswers = couple.api.holdReplies("getHousehold");
    await backToLovekeep();
    const laterAnswers = couple.api.holdReplies("getHousehold");
    await backToLovekeep();
    await act(async () => earlierAnswers());

    await samGivesTheirNameAndEmail(couple, "Sammy");
    await act(async () => laterAnswers());

    expect(await screen.findByText("Welcome, Alex & Sammy")).toBeOnTheScreen();
  });

  it("leaves Home as it was when Lovekeep can't be reached", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { backToLovekeep } = await alexsPhone(couple);

    couple.api.setUnreachable(true);
    await backToLovekeep();

    expect(screen.getByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Start a meeting now" })).toBeEnabled();
  });

  it("opens setup when there's no Household any more", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { api, householdGoes } = householdThatCanGo(couple);
    const { backToLovekeep } = await alexsPhone(couple, { api });

    householdGoes();
    await backToLovekeep();

    expect(await screen.findByRole("header", { name: "Set up Lovekeep" })).toBeOnTheScreen();
  });

  it.each([
    ["the Household loads", new Set(["getMeetingSchedule"] as const)],
    ["nothing loads", true],
  ])("leaves a schedule being filled in as it was when %s", async (_, outOfReach) => {
    const couple = await alexWithSamNotYetJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    await press("Schedule");
    await fireEvent.press(await screen.findByRole("radio", { name: "Every 2 weeks" }));

    couple.api.setUnreachable(outOfReach);
    await backToLovekeep();

    expect(screen.getByRole("radio", { name: "Every 2 weeks" })).toBeSelected();
    expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
  });

  it("doesn't undo a name saved after it was asked for", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { api } = couple;
    let slow = false;
    let answerWithTheOldName = () => {};
    const getHousehold: typeof api.getHousehold = async (token) => {
      const answer = await api.getHousehold(token);
      if (slow) await new Promise<void>((released) => (answerWithTheOldName = released));
      return answer;
    };
    const { backToLovekeep } = await alexsPhone(couple, { api: { ...api, getHousehold } });
    slow = true;
    await backToLovekeep();
    slow = false;
    await press("Edit names");
    await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Samuel");
    await press("Save");
    expect(await screen.findByText("Welcome, Alex & Samuel")).toBeOnTheScreen();

    await act(async () => answerWithTheOldName());

    expect(screen.getByText("Welcome, Alex & Samuel")).toBeOnTheScreen();
  });

  it("doesn't open Lovekeep again after signing out", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    const reloadAnswers = couple.api.holdReplies("getHousehold");
    await backToLovekeep();
    await press("Your data");
    await press("Sign out");
    await screen.findByRole("button", { name: "Get started" });

    await act(async () => reloadAnswers());

    expect(screen.getByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });
});

it("offers Try again on a schedule told there's no Household when there is one", async () => {
  const couple = await alexWithSamNotYetJoined();
  let contradictsItself = true;
  const getMeetingSchedule: typeof couple.api.getMeetingSchedule = async (token) =>
    contradictsItself ? err("household-not-set-up") : couple.api.getMeetingSchedule(token);
  await alexsPhone(couple, { api: { ...couple.api, getMeetingSchedule } });

  await press("Schedule");
  expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  contradictsItself = false;
  await press("Try again");

  expect(await screen.findByRole("radio", { name: "Every 2 weeks" })).toBeOnTheScreen();
});

describe("after signing out", () => {
  const signedOut = async () => {
    const couple = await alexWithSamNotYetJoined();
    const apple = makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] });
    const phone = await alexsPhone(couple, { signInWith: { apple } });
    await press("Your data");
    await press("Sign out");
    await screen.findByRole("button", { name: "Get started" });
    return { ...couple, ...phone };
  };

  it("stays signed out on coming back to Lovekeep", async () => {
    const { backToLovekeep } = await signedOut();

    await backToLovekeep();

    expect(screen.getByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("no longer listens for a return to Lovekeep", async () => {
    const couple = await alexWithSamNotYetJoined();
    const { listensForReturns } = await alexsPhone(couple);
    expect(listensForReturns()).toBe(true);

    await press("Your data");
    await press("Sign out");
    await screen.findByRole("button", { name: "Get started" });

    expect(listensForReturns()).toBe(false);
  });

  it("says Lovekeep can't be reached when the Household can't be loaded on signing in again", async () => {
    const { api } = await signedOut();
    api.setUnreachable(new Set(["getHousehold"]));

    await press("Get started");
    await press("Sign in with Apple");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  });
});

describe("a late answer", () => {
  const alexsPhoneWithKimNext = async (
    apiFor = ({ api }: Couple): LovekeepApi => api,
    overrides: FakeDepsOverrides = {},
  ) => {
    const couple = await alexWithSamNotYetJoined();
    const kim = await signedIn(couple.api, "Kim");
    await couple.api.setUpHousehold(kim, {
      yourName: "Kim",
      otherMembers: [{ name: "Lee" }],
      language: "en",
      timeZone: "America/New_York",
    });
    const apple = makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Kim" })] });
    const phone = await alexsPhone(couple, { api: apiFor(couple), signInWith: { apple }, ...overrides });
    return { ...couple, ...phone };
  };

  const signOutFromHome = async () => {
    await press("Your data");
    await press("Sign out");
    await screen.findByRole("button", { name: "Get started" });
  };

  const kimSignsIn = async () => {
    await press("Get started");
    await press("Sign in with Apple");
  };

  describe.each([
    ["accepted", undefined],
    ["refused", err("email-owned-by-member" as const)],
  ])("to a save that was %s", (_, refusal) => {
    const signedOutWithASaveUnanswered = async () => {
      const { api } = await alexsPhoneWithKimNext((couple) => ({
        ...couple.api,
        updateHousehold: async (...save) => {
          const saved = await couple.api.updateHousehold(...save);
          return refusal ?? saved;
        },
      }));
      const saveAnswers = api.holdReplies("updateHousehold");
      await press("Edit names");
      await press("Save");
      await press("Back");
      await signOutFromHome();
      return { api, saveAnswers };
    };

    it("doesn't open Lovekeep again", async () => {
      const { saveAnswers } = await signedOutWithASaveUnanswered();

      await act(async () => saveAnswers());

      expect(screen.getByRole("button", { name: "Get started" })).toBeOnTheScreen();
    });

    it("leaves the next person their own Household, still loading when it arrives", async () => {
      const { api, saveAnswers } = await signedOutWithASaveUnanswered();
      const kimsHouseholdArrives = api.holdReplies("getHousehold");
      await kimSignsIn();

      await act(async () => saveAnswers());
      await act(async () => kimsHouseholdArrives());

      expect(await screen.findByText("Welcome, Kim & Lee")).toBeOnTheScreen();
    });
  });

  const topicAdded = async () => {
    const { api, alex } = await alexsPhoneWithKimNext();
    const answers = api.holdReplies("addTopic");
    await fireEvent.changeText(screen.getByLabelText("New topic"), "Daycare costs");
    await press("Add");
    await signOutFromHome();
    api.endSession(alex);
    return answers;
  };

  const meetingStarted = async () => {
    const { api, alex } = await alexsPhoneWithKimNext();
    const answers = api.holdReplies("startMeeting");
    await press("Start a meeting now");
    await signOutFromHome();
    api.endSession(alex);
    return answers;
  };

  const exportUnanswered = async () => {
    const exportSharer = makeFakeExportSharer();
    const { api, alex } = await alexsPhoneWithKimNext(undefined, { exportSharer });
    const answers = api.holdReplies("exportHousehold");
    await press("Your data");
    await press("Export our data");
    return { api, alex, answers, exportSharer };
  };

  const dataExported = async () => {
    const { api, alex, answers } = await exportUnanswered();
    await press("Back");
    await signOutFromHome();
    api.endSession(alex);
    return answers;
  };

  const signedOutTwice = async () => {
    const { api, alex } = await alexsPhoneWithKimNext();
    const firstAnswers = api.holdReplies("unregisterDeviceToken");
    await press("Your data");
    await press("Sign out");
    await press("Back");
    const secondAnswers = api.holdReplies("unregisterDeviceToken");
    secondAnswers();
    await signOutFromHome();
    api.endSession(alex);
    return firstAnswers;
  };

  const signedOutWithNoDeviceToken = async () => {
    let answers = () => {};
    const pushRegistration = makeFakePushRegistration({
      issued: new Promise((released) => (answers = released)),
      refuse: "not-allowed",
      unavailableAtSignOut: true,
    });
    const { api, alex, backToLovekeep } = await alexsPhoneWithKimNext(undefined, { pushRegistration });
    await press("Your data");
    await press("Sign out");
    await press("Back");
    api.endSession(alex);
    await backToLovekeep();
    return answers;
  };

  const everythingDeleted = async () => {
    let answers = () => {};
    const { api, clock, backToLovekeep } = await alexsPhoneWithKimNext((couple) => ({
      ...couple.api,
      deleteHousehold: async (token) => {
        const deleted = await couple.api.deleteHousehold(token);
        await new Promise<void>((released) => (answers = released));
        return deleted;
      },
    }));
    const agendaIsAnswered = api.holdNextRequest("getAgenda");
    await backToLovekeep();
    await press("Your data");
    await press("Delete account");
    clock.advance(1000);
    await press("Delete everything");
    await act(async () => agendaIsAnswered());
    return () => answers();
  };

  it.each([
    ["adding a Topic", topicAdded],
    ["starting a Meeting", meetingStarted],
    ["an export", dataExported],
    ["a first Sign out", signedOutTwice],
    ["a first Sign out on a phone with no device token", signedOutWithNoDeviceToken],
    ["Delete everything", everythingDeleted],
  ])("leaves the next person on their own Home when it was to %s", async (_, askedThenSignedOut) => {
    const answers = await askedThenSignedOut();
    await kimSignsIn();
    await screen.findByText("Welcome, Kim & Lee");

    await act(async () => answers());

    expect(screen.getByText("Welcome, Kim & Lee")).toBeOnTheScreen();
  });

  it("doesn't share an export that worked once nobody is signed in", async () => {
    const { answers, exportSharer } = await exportUnanswered();
    await press("Back");
    await signOutFromHome();

    await act(async () => answers());

    expect(exportSharer.shared()).toEqual([]);
    expect(screen.getByRole("button", { name: "Get started" })).toBeOnTheScreen();
  });

  it("doesn't share an export that worked once the next person has signed in", async () => {
    const { answers, exportSharer } = await exportUnanswered();
    await press("Back");
    await signOutFromHome();
    await kimSignsIn();
    await screen.findByText("Welcome, Kim & Lee");

    await act(async () => answers());

    expect(exportSharer.shared()).toEqual([]);
    expect(screen.getByText("Welcome, Kim & Lee")).toBeOnTheScreen();
  });

  it("doesn't share an export still being prepared once the next person has signed in", async () => {
    const { answers, exportSharer } = await exportUnanswered();
    const shareGoesOn = exportSharer.holdShares();
    await act(async () => answers());
    await press("Back");
    await signOutFromHome();
    await kimSignsIn();
    await screen.findByText("Welcome, Kim & Lee");

    await act(async () => shareGoesOn());

    expect(exportSharer.shared()).toEqual([]);
    expect(screen.getByText("Welcome, Kim & Lee")).toBeOnTheScreen();
  });

  it("shares an export that worked while the person who asked is still signed in", async () => {
    const { answers, exportSharer } = await exportUnanswered();

    await act(async () => answers());

    expect(exportSharer.shared()).toEqual([expect.objectContaining({ contents: expect.stringContaining("Alex") })]);
  });
});

describe("when an answer says the Household may be gone, but Lovekeep can't be reached to check", () => {
  const alexOnHome = async () => {
    const couple = await alexWithSamNotYetJoined();
    const api = { ...couple.api, getMeetingSchedule: async () => err("household-not-set-up") };
    await renderAppWith(couple.phoneOf(couple.alex, { api }));
    await screen.findByText("Welcome, Alex & Sam");
    couple.api.setUnreachable(new Set(["getHousehold"]));
    return couple;
  };

  it("offers Try again on the screen that asked", async () => {
    await alexOnHome();

    await press("Schedule");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByRole("header", { name: "Meeting schedule" })).toBeOnTheScreen();
  });

  it("offers Try again beside the Topics, keeping what was typed", async () => {
    const { api, alex } = await alexOnHome();
    api.endSession(alex);

    await fireEvent.changeText(screen.getByLabelText("New topic"), "Daycare costs");
    await press("Add");

    expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(screen.getByLabelText("New topic")).toHaveDisplayValue("Daycare costs");
  });
});
