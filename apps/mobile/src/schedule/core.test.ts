import { err, MemberId, ok, type MeetingScheduleView, type MemberView } from "@lovekeep/shared";
import {
  afterScheduleChanged,
  cadenceDescription,
  formValuesFor,
  inviteRecipientsOf,
  meetingShowingMessage,
  messageNow,
  screenAfterLoading,
  settingFrom,
  type ScheduleFormValues,
} from "./core";

const everyOtherTuesday: ScheduleFormValues = {
  cadence: "every-2-weeks",
  week: "first",
  weekday: "tuesday",
  time: "19:00",
};

const schedule = (cadence: MeetingScheduleView["cadence"]): MeetingScheduleView => ({
  cadence,
  time: "19:00",
  timeZone: "America/New_York",
  firstOn: "2026-11-24",
  upcoming: [],
});

const weeklyTuesdays = schedule({ kind: "every-n-weeks", interval: 1, weekday: "tuesday" });

describe("settingFrom", () => {
  it("repeats every N weeks on the weekday, at the time, leaving the zone to the Household", () => {
    expect(settingFrom(everyOtherTuesday)).toEqual({
      cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
      time: "19:00",
    });
  });

  it("repeats monthly on the chosen week's weekday", () => {
    expect(settingFrom({ ...everyOtherTuesday, cadence: "monthly", week: "last" })).toEqual({
      cadence: { kind: "monthly", week: "last", weekday: "tuesday" },
      time: "19:00",
    });
  });
});

describe("formValuesFor", () => {
  it("fills the form from the schedule being changed", () => {
    expect(formValuesFor(schedule({ kind: "monthly", week: "third", weekday: "sunday" }))).toEqual({
      cadence: "monthly",
      week: "third",
      weekday: "sunday",
      time: "19:00",
    });
    expect(formValuesFor(schedule({ kind: "every-n-weeks", interval: 3, weekday: "friday" }))).toMatchObject({
      cadence: "every-3-weeks",
      weekday: "friday",
    });
  });

  it("starts a new schedule at a weekly evening", () => {
    expect(formValuesFor(undefined)).toEqual({ cadence: "weekly", week: "first", weekday: "sunday", time: "19:00" });
  });
});

describe("cadenceDescription", () => {
  it.each([
    [{ kind: "every-n-weeks", interval: 1, weekday: "tuesday" } as const, "Every Tuesday at 7:00 PM"],
    [{ kind: "every-n-weeks", interval: 3, weekday: "tuesday" } as const, "Every 3 weeks on Tuesday at 7:00 PM"],
    [{ kind: "monthly", week: "last", weekday: "friday" } as const, "The last Friday of every month at 7:00 PM"],
  ])("describes %j in words", (cadence, words) => {
    const strings = {
      "schedule.everyWeek": "Every {{weekday}} at {{time}}",
      "schedule.everyNWeeks": "Every {{count}} weeks on {{weekday}} at {{time}}",
      "schedule.monthly": "The {{week}} {{weekday}} of every month at {{time}}",
      "schedule.ordinals.last": "last",
    } as Record<string, string>;
    const t = (key: string, params: Record<string, string | number> = {}) =>
      (strings[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

    expect(cadenceDescription(schedule(cadence), "en", t)).toBe(words);
  });
});

describe("screenAfterLoading", () => {
  it("shows the schedule, or the form when there's none yet", () => {
    expect(screenAfterLoading(ok(weeklyTuesdays))).toEqual({ kind: "loaded", schedule: weeklyTuesdays });
    expect(screenAfterLoading(err("no-meeting-schedule"))).toEqual({ kind: "loaded", schedule: undefined });
  });

  it("offers a retry when Lovekeep can't be reached, and leaves a lost session to the session", () => {
    expect(screenAfterLoading(err("unreachable"))).toEqual({ kind: "unreachable" });
    expect(screenAfterLoading(err("signed-out"))).toBeUndefined();
    expect(screenAfterLoading(err("household-not-set-up"))).toBeUndefined();
  });
});

const ALEX = MemberId.parse("0b9c1c52-6f0e-4a0e-9a55-0d5a5f0c1a11");
const SAM = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const member = (name: string, email?: string): MemberView => ({
  id: name === "Alex" ? ALEX : SAM,
  name,
  loveLanguages: [],
  linked: false,
  you: false,
  ...(email ? { email } : {}),
});

describe("inviteRecipientsOf", () => {
  it.each([
    ["both", "alex@example.com", "sam@example.com"],
    ["you", "alex@example.com", undefined],
    ["partner", undefined, "sam@example.com"],
    ["none", undefined, undefined],
  ] as const)("is %s, by whose email is on file", (recipients, yourEmail, partnerEmail) => {
    expect(inviteRecipientsOf({ you: member("Alex", yourEmail), partner: member("Sam", partnerEmail) })).toBe(recipients);
  });
});

const couple = { you: member("Alex"), partner: member("Sam") };

describe("afterScheduleChanged", () => {
  it.each([
    ["both", [ALEX, SAM]],
    ["you", [ALEX]],
    ["partner", [SAM]],
  ] as const)("names %s as sent the invite, by Lovekeep's answer rather than the emails on this phone", (recipients, sentTo) => {
    expect(afterScheduleChanged(ok({ schedule: weeklyTuesdays, invites: "sent", sentTo }), couple).message).toEqual({
      key: `schedule.invitesSent.${recipients}`,
      problem: false,
    });
  });

  it.each([
    ["not-sent", "schedule.invitesNotSent", true],
    ["no-recipients", "schedule.noRecipients", false],
    ["over-budget", "schedule.invitesOverBudget", true],
    ["unchanged", "schedule.invitesUnchanged", false],
  ] as const)("shows the saved schedule and says the invites were %s", (invites, key, problem) => {
    expect(afterScheduleChanged(ok({ schedule: weeklyTuesdays, invites, sentTo: [] }), couple)).toEqual({
      schedule: weeklyTuesdays,
      message: { key, problem },
    });
  });

  it.each([
    ["no-meeting-schedule", "schedule.scheduleGone"],
    ["not-an-occurrence", "schedule.notAnOccurrence"],
    ["occurrence-over", "schedule.occurrenceOver"],
    ["move-to-past", "schedule.moveToPast"],
    ["too-far-ahead", "schedule.tooFarAhead"],
    ["unreachable", "common.unreachable"],
  ] as const)("explains %s, keeping the schedule shown", (error, key) => {
    expect(afterScheduleChanged(err(error), couple)).toEqual({ message: { key, problem: true } });
  });

  it("leaves a lost session or Household to the session", () => {
    expect(afterScheduleChanged(err("signed-out"), couple)).toEqual({});
    expect(afterScheduleChanged(err("household-not-set-up"), couple)).toEqual({});
  });
});

describe("messageNow", () => {
  const noInviteSent = { key: "schedule.noRecipients", problem: false } as const;

  it("offers the email fields while no email is on file", () => {
    expect(messageNow(noInviteSent, "none")).toEqual({ ...noInviteSent, offersEmails: true });
  });

  it.each(["both", "you", "partner"] as const)("says how to send the invite once there's an email for %s", (recipients) => {
    expect(messageNow(noInviteSent, recipients)).toEqual({
      key: "schedule.invitesWaiting",
      problem: false,
      offersEmails: false,
    });
  });

  it("keeps any other message as it was, whoever has an email by now", () => {
    const invitesSent = { key: "schedule.invitesSent.both", problem: false } as const;
    expect(messageNow(invitesSent, "both")).toEqual({ ...invitesSent, offersEmails: false });
  });
});

describe("meetingShowingMessage", () => {
  const upcoming = [{ occurrence: "2026-11-24" }, { occurrence: "2026-12-01" }];

  it("puts what a save did beside the schedule", () => {
    expect(meetingShowingMessage(undefined, upcoming)).toBeUndefined();
  });

  it("puts what a change to one Meeting did beside that Meeting", () => {
    expect(meetingShowingMessage("2026-12-01", upcoming)).toBe("2026-12-01");
  });

  it("puts it beside the schedule when that Meeting is no longer listed", () => {
    expect(meetingShowingMessage("2026-12-08", upcoming)).toBeUndefined();
  });
});
