import { DeviceToken, ReminderId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { awaiting } from "../testing/device-tokens";
import { alexAndSam, alexId, jordanId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import {
  batchesOf,
  countsOf,
  afterPush,
  deliveriesFor,
  didAnything,
  receiptsAnswered,
  receiptsToCheck,
  dispatchReportOf,
  householdReminderFor,
  REMINDER_LATENESS_LIMIT_MS,
  reminderFor,
  remindersDue,
  remindersIncluding,
  remindersReadFrom,
  toRemindersExport,
  type Reminder,
  type StoredReminder,
} from "./core";

const meetingSoon = { title: "Lovekeep", body: "Your meeting starts in an hour." };
const reminderId = ReminderId.parse("00000000-0000-4000-8000-000000000001");
const now = new Date("2026-11-21T18:00:00.000Z");

const reminderDueAt = (dueAt: Date, key = "meeting-soon:2026-11-21"): Reminder => ({
  id: reminderId,
  householdId: alexAndSam.id,
  key,
  memberIds: [alexId, samId],
  dueAt,
  notification: meetingSoon,
});

describe("householdReminderFor", () => {
  it("is for every Member, and keeps how long a reminder sent once stays sent", () => {
    const sendsOnceUntil = new Date("2026-11-23T05:00:00.000Z");

    const reminder = householdReminderFor({
      household: alexAndSam,
      id: reminderId,
      request: { key: "meeting-soon:2026-11-21", dueAt: now, notification: meetingSoon, sendsOnceUntil },
    });

    expect(reminder.memberIds).toEqual([alexId, samId]);
    expect(reminder.sendsOnceUntil).toEqual(sendsOnceUntil);
  });
});

describe("reminderFor", () => {
  it("sends a reminder for the Household to every Member, in order", () => {
    const scheduled = reminderFor({
      household: alexAndSam,
      id: reminderId,
      request: {
        key: "meeting-soon:2026-11-21",
        for: { kind: "household" },
        dueAt: now,
        notification: meetingSoon,
      },
    });

    expect(scheduled).toEqual({ ok: true, value: reminderDueAt(now) });
  });

  it("sends a reminder for one Member to that Member alone", () => {
    const scheduled = reminderFor({
      household: alexAndSam,
      id: reminderId,
      request: { key: "action-item", for: { kind: "member", memberId: samId }, dueAt: now, notification: meetingSoon },
    });

    expect(scheduled.ok && scheduled.value.memberIds).toEqual([samId]);
  });

  it("refuses a Member from another Household", () => {
    const scheduled = reminderFor({
      household: alexAndSam,
      id: reminderId,
      request: { key: "action-item", for: { kind: "member", memberId: jordanId }, dueAt: now, notification: meetingSoon },
    });

    expect(scheduled).toEqual({ ok: false, error: "member-not-in-household" });
  });
});

describe("remindersDue", () => {
  it("sends a reminder whose time has come, and keeps one still ahead", () => {
    const due = reminderDueAt(now, "due");
    const ahead = reminderDueAt(new Date(now.getTime() + 1), "ahead");

    expect(remindersDue([due, ahead], now)).toEqual({ send: [due], expire: [] });
  });

  it("still sends a reminder up to the lateness limit late", () => {
    const late = reminderDueAt(new Date(now.getTime() - REMINDER_LATENESS_LIMIT_MS));

    expect(remindersDue([late], now)).toEqual({ send: [late], expire: [] });
  });

  it("expires a reminder later than the limit rather than send it out of its time", () => {
    const tooLate = reminderDueAt(new Date(now.getTime() - REMINDER_LATENESS_LIMIT_MS - 1));

    expect(remindersDue([tooLate], now)).toEqual({ send: [], expire: [tooLate] });
  });
});

describe("deliveriesFor", () => {
  it("delivers each reminder's notification to each of its Members", () => {
    const forSam = { ...reminderDueAt(now, "sam"), memberIds: [samId] };
    const other = { title: "Lovekeep", body: "Sam's birthday is in two weeks." };

    expect(deliveriesFor([reminderDueAt(now), { ...forSam, notification: other }])).toEqual([
      { memberId: alexId, notification: meetingSoon },
      { memberId: samId, notification: meetingSoon },
      { memberId: samId, notification: other },
    ]);
  });
});

describe("remindersReadFrom", () => {
  const opensASummary = { ...meetingSoon, opens: { kind: "summary", meetingId: firstMeetingId } } as const;
  const readable = { ...reminderDueAt(now), notification: opensASummary } satisfies StoredReminder;
  const otherId = ReminderId.parse("00000000-0000-4000-8000-000000000002");
  const thirdId = ReminderId.parse("00000000-0000-4000-8000-000000000003");

  it("sends a reminder whose link can't be read without its link", () => {
    const linkUnreadable = { ...readable, id: otherId, notification: { ...meetingSoon, opens: "unreadable" } } as const;

    expect(remindersReadFrom([readable, linkUnreadable])).toEqual({
      readable: [readable, { ...readable, id: otherId, notification: meetingSoon }],
      givenUp: [],
    });
  });

  it("gives up a reminder whose recipients can't be read, and reads the others", () => {
    const recipientsUnreadable = { ...readable, id: otherId, memberIds: "unreadable" } as const;
    const bothUnreadable = { ...recipientsUnreadable, id: thirdId, notification: { ...meetingSoon, opens: "unreadable" } } as const;

    expect(remindersReadFrom([recipientsUnreadable, readable, bothUnreadable])).toEqual({
      readable: [readable],
      givenUp: [otherId, thirdId],
    });
  });
});

describe("didAnything", () => {
  it("is true once a dispatch expired, delivered or gave up anything", () => {
    const nothing = { expired: 0, deliveries: { sent: 0, "no-devices": 0, "not-sent": 0 }, givenUp: [] };
    expect(didAnything(nothing)).toBe(false);
    expect(didAnything({ ...nothing, deliveries: { sent: 0, "no-devices": 1, "not-sent": 0 } })).toBe(true);
    expect(didAnything({ ...nothing, givenUp: [reminderId] })).toBe(true);
  });
});

describe("countsOf", () => {
  it("names each count of a dispatch report, and nothing else", () => {
    expect(
      countsOf({ expired: 1, deliveries: { sent: 2, "no-devices": 3, "not-sent": 4 }, givenUp: [reminderId] }),
    ).toBe("expired 1, sent 2, no-devices 3, not-sent 4, given up 1");
  });
});

describe("batchesOf", () => {
  it("splits items into batches of a size, the last one holding the rest", () => {
    expect(batchesOf([], 2)).toEqual([]);
    expect(batchesOf([1, 2, 3, 4], 2)).toEqual([[1, 2], [3, 4]]);
    expect(batchesOf([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("dispatchReportOf", () => {
  it("counts the reminders expired and each kind of delivery, and names those given up", () => {
    const tooLate = reminderDueAt(new Date("2026-11-20T18:00:00.000Z"));

    expect(dispatchReportOf([tooLate], ["sent", "not-sent", "sent", "no-devices"], [reminderId])).toEqual({
      expired: 1,
      deliveries: { sent: 2, "no-devices": 1, "not-sent": 1 },
      givenUp: [reminderId],
    });
  });
});

describe("remindersIncluding", () => {
  it("keeps the reminders that include the viewer's Member, and leaves out another Member's own", () => {
    const forSam = { ...reminderDueAt(now, "sam"), memberIds: [samId] };
    const forAlex = { ...reminderDueAt(now, "alex"), memberIds: [alexId] };
    const alex = { provider: "apple", subject: "apple-alex" } as const;

    expect(remindersIncluding([reminderDueAt(now), forSam, forAlex], alexAndSam, alex)).toEqual([
      reminderDueAt(now),
      forAlex,
    ]);
    expect(remindersIncluding([forAlex], alexAndSam, { provider: "apple", subject: "apple-jordan" })).toEqual([]);
  });
});

describe("toRemindersExport", () => {
  it("lists each reminder with its Members, time and text, soonest first", () => {
    const later = reminderDueAt(new Date("2026-11-28T18:00:00.000Z"), "meeting-soon:2026-11-28");

    expect(toRemindersExport([later, reminderDueAt(now)])).toEqual([
      {
        key: "meeting-soon:2026-11-21",
        memberIds: [alexId, samId],
        dueAt: "2026-11-21T18:00:00.000Z",
        title: "Lovekeep",
        body: "Your meeting starts in an hour.",
      },
      {
        key: "meeting-soon:2026-11-28",
        memberIds: [alexId, samId],
        dueAt: "2026-11-28T18:00:00.000Z",
        title: "Lovekeep",
        body: "Your meeting starts in an hour.",
      },
    ]);
  });
});

describe("push follow-up", () => {
  const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");
  const samsTablet = DeviceToken.parse("ExponentPushToken[sams-tablet]");
  const samsWatch = DeviceToken.parse("ExponentPushToken[sams-watch]");
  const sentAt = new Date("2026-11-21T17:00:00.000Z");
  const phoneRegisteredAt = new Date("2026-11-21T12:00:00.000Z");
  const tabletRegisteredAt = new Date("2026-11-21T12:01:00.000Z");

  describe("afterPush", () => {
    it("forgets the Devices the push service says are gone, and awaits a receipt for each it accepted", () => {
      expect(
        afterPush({ memberId: samId, sentAt }, [
          { token: samsPhone, registeredAt: phoneRegisteredAt, answer: "device-gone" },
          { token: samsTablet, registeredAt: tabletRegisteredAt, answer: "accepted", receiptId: "receipt-tablet" },
          { token: samsWatch, registeredAt: phoneRegisteredAt, answer: "refused" },
        ]),
      ).toEqual({
        forget: [{ token: samsPhone, memberId: samId, registeredAt: phoneRegisteredAt }],
        awaitReceipts: [awaiting("receipt-tablet", samsTablet, tabletRegisteredAt, sentAt)],
      });
    });
  });

  describe("receiptsToCheck", () => {
    it("drops receipts the push service no longer keeps, and asks for the rest", () => {
      const discardedBy = new Date("2026-11-21T18:00:00.000Z");
      const old = awaiting("receipt-old", samsPhone, phoneRegisteredAt, new Date(discardedBy.getTime() - 1));
      const fresh = awaiting("receipt-fresh", samsTablet, tabletRegisteredAt, discardedBy);

      expect(receiptsToCheck([old, fresh], discardedBy)).toEqual({ expired: ["receipt-old"], ask: [fresh] });
    });
  });

  describe("receiptsAnswered", () => {
    it("forgets a Device a receipt says is gone, settles every receipt answered, and keeps awaiting the rest", () => {
      const asked = [
        awaiting("receipt-phone", samsPhone, phoneRegisteredAt, sentAt),
        awaiting("receipt-tablet", samsTablet, tabletRegisteredAt, sentAt),
        awaiting("receipt-watch", samsWatch, phoneRegisteredAt, sentAt),
        awaiting("receipt-unanswered", samsPhone, phoneRegisteredAt, sentAt),
      ];
      const answers = new Map([
        ["receipt-phone", "device-gone"],
        ["receipt-tablet", "delivered"],
        ["receipt-watch", "failed"],
      ] as const);

      expect(receiptsAnswered(asked, answers)).toEqual({
        forget: [{ token: samsPhone, memberId: samId, registeredAt: phoneRegisteredAt }],
        settle: ["receipt-phone", "receipt-tablet", "receipt-watch"],
      });
    });
  });
});
