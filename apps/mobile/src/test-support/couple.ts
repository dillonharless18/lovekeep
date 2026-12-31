import { err, ok, type LoveLanguages, type MemberChanges } from "@lovekeep/shared";
import { act, screen } from "@testing-library/react-native";
import { makeFakeLovekeepApi, type FakeLovekeepApi } from "../api/fake-lovekeep-api";
import type { LovekeepApi } from "../api/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeDeps, type FakeDepsOverrides } from "../fake-deps";
import { makeFakeAppForeground } from "../foreground/fake-app-foreground";
import { makeFakeSessionStore } from "../session/fake-session-store";
import { renderAppWith } from "./render-app";

export const signedIn = async (api: FakeLovekeepApi, person: string) => {
  api.registerIdentityToken(person, "apple");
  const answer = await api.signIn({ provider: "apple", identityToken: person });
  if (!answer.ok) throw new Error(answer.error);
  return answer.value.sessionToken;
};

export const alexWithSamNotYetJoined = async () => {
  const clock = makeFakeClock(new Date("2026-11-21T15:00:00.000Z"));
  const api = makeFakeLovekeepApi({ now: clock.now });
  const alex = await signedIn(api, "Alex");
  const sam = await signedIn(api, "Sam");
  await api.setUpHousehold(alex, {
    yourName: "Alex",
    otherMembers: [{ name: "Sam" }],
    language: "en",
    timeZone: "America/New_York",
  });
  const phoneOf = (sessionToken: string, overrides: FakeDepsOverrides = {}) =>
    makeFakeDeps({ api, clock, sessionStore: makeFakeSessionStore(sessionToken), ...overrides });
  return { api, clock, alex, sam, phoneOf };
};

export type Couple = Awaited<ReturnType<typeof alexWithSamNotYetJoined>>;

export const alexMakesACode = async ({ api, alex }: Couple) => {
  const made = await api.createHouseholdInvite(alex);
  if (!made.ok) throw new Error(made.error);
  return made.value.joinCode;
};

export const alexSaysItWasSam = async ({ api, alex }: Couple) => {
  const invite = await api.getHouseholdInvite(alex);
  if (!invite.ok || !invite.value.waitingJoin) throw new Error("Nobody is waiting");
  await api.confirmWaitingJoin(alex, invite.value.waitingJoin.id);
};

export const samJoins = async (couple: Couple, joinCode: string) => {
  await couple.api.redeemJoinCode(couple.sam, joinCode);
  await alexSaysItWasSam(couple);
};

export const bothJoined = async () => {
  const couple = await alexWithSamNotYetJoined();
  await samJoins(couple, await alexMakesACode(couple));
  return couple;
};

export const changeOwnDetails = async (api: LovekeepApi, sessionToken: string, details: Omit<MemberChanges, "id">) => {
  const household = await api.getHousehold(sessionToken);
  if (!household.ok) throw new Error(household.error);
  const members = household.value.members.flatMap(({ id, you }) => (you ? [{ id, ...details }] : []));
  const changed = await api.updateHousehold(sessionToken, { members });
  if (!changed.ok) throw new Error(changed.error);
};

export const choosesLoveLanguages = async ({ api }: Couple, person: string, loveLanguages: LoveLanguages, whose: "own" | "partners" = "own") => {
  const household = await api.getHousehold(person);
  const member = household.ok && household.value.members.find(({ you }) => you === (whose === "own"));
  if (!member) throw new Error("Nobody to choose for");
  const set = await api.setLoveLanguages(person, member.id, loveLanguages);
  if (!set.ok) throw new Error(set.error);
};

export const loveLanguagesSeenBy = async ({ api }: Couple, person: string) => {
  const household = await api.getHousehold(person);
  return household.ok && household.value.members.map(({ loveLanguages }) => loveLanguages);
};

export const householdThatCanGo = ({ api }: Couple) => {
  let gone = false;
  const getHousehold: LovekeepApi["getHousehold"] = async (token) => {
    const answer = await api.getHousehold(token);
    return gone ? err("household-not-set-up") : answer;
  };
  const getJoinProgress: LovekeepApi["getJoinProgress"] = async (token) =>
    gone ? ok({ status: "not-waiting" }) : api.getJoinProgress(token);
  return {
    api: { ...api, getHousehold, getJoinProgress },
    householdGoes: () => {
      gone = true;
    },
    householdComesBack: () => {
      gone = false;
    },
  };
};

const phoneOnHome = async (couple: Couple, sessionToken: string, welcome: string, overrides: FakeDepsOverrides) => {
  const appForeground = makeFakeAppForeground();
  await renderAppWith(couple.phoneOf(sessionToken, { appForeground, ...overrides }));
  await screen.findByText(welcome);
  return {
    backToLovekeep: () => act(async () => appForeground.returnToLovekeep()),
    listensForReturns: appForeground.isListenedTo,
  };
};

export const alexsPhone = (couple: Couple, overrides: FakeDepsOverrides = {}) =>
  phoneOnHome(couple, couple.alex, "Welcome, Alex & Sam", overrides);

export const samsPhone = (couple: Couple, overrides: FakeDepsOverrides = {}) =>
  phoneOnHome(couple, couple.sam, "Welcome, Sam & Alex", overrides);
