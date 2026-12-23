import { err, MemberId, ok, type MeetingScheduleView, type MemberView } from "@kin/shared";
import {
  afterScheduleChanged,
  cadenceDescription,
  formValuesFor,
  inviteRecipientsOf,
  messageBeside,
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

  it("offers a retry when Kin can't be reached, and leaves a lost session to the session", () => {
    expect(screenAfterLoading(err("unreachable"))).toEqual({ kind: "unreachable" });
    expect(screenAfterLoading(err("signed-out"))).toBeUndefined();
    expect(screenAfterLoading(err("household-not-set-up"))).toBeUndefined();
  });
});

const member = (name: string, email?: string): MemberView => ({
  id: MemberId.parse("0b9c1c52-6f0e-4a0e-9a55-0d5a5f0c1a11"),
  name,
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

describe("afterScheduleChanged", () => {
  it.each([
    ["both", "schedule.invitesSent.both"],
    ["you", "schedule.invitesSent.you"],
    ["partner", "schedule.invitesSent.partner"],
    ["none", "schedule.invitesSent.both"],
  ] as const)("shows the saved schedule and says who the invites went to: %s", (recipients, key) => {
    expect(afterScheduleChanged(ok({ schedule: weeklyTuesdays, invites: "sent" }), recipients)).toEqual({
      schedule: weeklyTuesdays,
      message: { key, problem: false },
    });
  });

  it.each([
    ["not-sent", "schedule.invitesNotSent", true],
    ["no-recipients", "schedule.noRecipients", false],
    ["over-budget", "schedule.invitesOverBudget", true],
    ["unchanged", "schedule.invitesUnchanged", false],
  ] as const)("shows the saved schedule and says the invites were %s", (invites, key, problem) => {
    expect(afterScheduleChanged(ok({ schedule: weeklyTuesdays, invites }), "both")).toEqual({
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
    expect(afterScheduleChanged(err(error), "both")).toEqual({ message: { key, problem: true } });
  });

  it("leaves a lost session or Household to the session", () => {
    expect(afterScheduleChanged(err("signed-out"), "both")).toEqual({});
    expect(afterScheduleChanged(err("household-not-set-up"), "both")).toEqual({});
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
    const sentToYou = { key: "schedule.invitesSent.you", problem: false } as const;
    expect(messageNow(sentToYou, "both")).toEqual({ ...sentToYou, offersEmails: false });
  });
});

describe("messageBeside", () => {
  const upcoming = [{ occurrence: "2026-11-24" }, { occurrence: "2026-12-01" }];

  it("puts what a save did beside the schedule", () => {
    expect(messageBeside(undefined, upcoming)).toBeUndefined();
  });

  it("puts what a change to one Meeting did beside that Meeting", () => {
    expect(messageBeside("2026-12-01", upcoming)).toBe("2026-12-01");
  });

  it("puts it beside the schedule when that Meeting is no longer listed", () => {
    expect(messageBeside("2026-12-08", upcoming)).toBeUndefined();
  });
});
