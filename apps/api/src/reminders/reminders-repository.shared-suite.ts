import { ReminderId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam, alexIdentity, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import type { Reminder, StoredReminder } from "./core";
import { makeFakePushNotifier } from "./fake-push-notifier";
import type { RemindersRepository } from "./ports";
import { makeReminders } from "./shell";

export type UnreadablePart = "recipients" | "link";

export type RemindersRepositorySubject = {
  readonly repository: RemindersRepository;
  readonly deleteHousehold: (household: Household) => Promise<void>;
  readonly storeUnreadable: (reminder: Reminder, part: UnreadablePart) => Promise<void>;
};

const reminder = (id: string, household: Household, key: string, dueAt: string): Reminder => ({
  id: ReminderId.parse(id),
  householdId: household.id,
  key,
  memberIds: household.members.map((member) => member.id),
  dueAt: new Date(dueAt),
  notification: { title: "Kin", body: `Reminder ${key}` },
});

const soonest = reminder("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", alexAndSam, "meeting:2026-11-21", "2026-11-21T18:00:00.000Z");
const later = reminder("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", alexAndSam, "meeting:2026-11-28", "2026-11-28T18:00:00.000Z");
const jordansAndRileys = reminder("3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f", jordanAndRiley, "meeting:2026-11-21", "2026-11-21T17:00:00.000Z");

const whenAllAreDue = new Date("2026-12-31T00:00:00.000Z");
const moreThanTheSuiteHolds = 1_000;
const everyPending = (repository: RemindersRepository) => repository.pending(whenAllAreDue, moreThanTheSuiteHolds);

export const describeRemindersRepository = (
  name: string,
  makeSubject: (households: readonly Household[]) => Promise<RemindersRepositorySubject>,
) => {
  const makeRepository = async () => (await makeSubject([alexAndSam, jordanAndRiley])).repository;
  const saved = async (repository: RemindersRepository, ...reminders: readonly Reminder[]) => {
    for (const each of reminders) {
      const result = await repository.save(each);
      if (!result.ok) throw new Error(result.error);
    }
    return repository;
  };

  describe(`RemindersRepository: ${name}`, () => {
    it("holds the reminders due by a time across Households, soonest first, with all they carry", async () => {
      const repository = await saved(await makeRepository(), later, jordansAndRileys, soonest);

      expect(await repository.pending(soonest.dueAt, moreThanTheSuiteHolds)).toEqual([jordansAndRileys, soonest]);
      expect(await repository.allFor(alexAndSam.id)).toEqual([soonest, later]);
    });

    it("names the Households holding a reminder under a key, until it is taken", async () => {
      const repository = await saved(await makeRepository(), soonest, later, jordansAndRileys);

      const before = await repository.householdsHolding(soonest.key);
      await repository.take([soonest.id]);

      expect(before).toEqual(new Set([alexAndSam.id, jordanAndRiley.id]));
      expect(await repository.householdsHolding(soonest.key)).toEqual(new Set([jordanAndRiley.id]));
      expect(await repository.householdsHolding("no-such-key")).toEqual(new Set());
    });

    it("keeps what a reminder's notification opens", async () => {
      const opensASummary = {
        ...soonest,
        notification: { ...soonest.notification, opens: { kind: "summary", meetingId: firstMeetingId } },
      } satisfies Reminder;
      const repository = await saved(await makeRepository(), opensASummary);

      expect(await repository.allFor(alexAndSam.id)).toEqual([opensASummary]);
    });

    it("holds at most the number of due reminders asked for, soonest first", async () => {
      const repository = await saved(await makeRepository(), later, jordansAndRileys, soonest);

      expect(await repository.pending(whenAllAreDue, 2)).toEqual([jordansAndRileys, soonest]);
    });

    it("replaces a Household's reminder saved again under the same key", async () => {
      const repository = await saved(await makeRepository(), soonest, jordansAndRileys);

      const moved = {
        ...soonest,
        id: ReminderId.parse("4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70"),
        dueAt: new Date("2026-11-22T18:00:00.000Z"),
      };
      await saved(repository, moved);

      expect(await repository.allFor(alexAndSam.id)).toEqual([moved]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordansAndRileys]);
    });

    it("refuses to keep a reminder for a Household that's gone", async () => {
      const { repository, deleteHousehold } = await makeSubject([alexAndSam, jordanAndRiley]);
      await deleteHousehold(alexAndSam);

      expect(await repository.save(soonest)).toEqual({ ok: false, error: "household-gone" });
      expect(await repository.save(jordansAndRileys)).toEqual({ ok: true, value: undefined });
      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
    });

    it("cancels a reminder by its key, again without complaint, and only in its Household", async () => {
      const repository = await saved(await makeRepository(), soonest, later, jordansAndRileys);

      await repository.cancel(alexAndSam.id, soonest.key);
      await repository.cancel(alexAndSam.id, soonest.key);

      expect(await everyPending(repository)).toEqual([jordansAndRileys, later]);
    });

    it("cancels every reminder whose key starts with a prefix, only in its Household", async () => {
      const unrelated = reminder("4d5e6f7a-8b9c-4d0e-8f1a-3b4c5d6e7f8a", alexAndSam, "important-date:%:2026-11-21", "2026-11-21T19:00:00.000Z");
      const repository = await saved(await makeRepository(), soonest, later, jordansAndRileys, unrelated);

      await repository.cancelStartingWith(alexAndSam.id, "meeting:");
      await repository.cancelStartingWith(alexAndSam.id, "important-date:_");

      expect(await everyPending(repository)).toEqual([jordansAndRileys, unrelated]);
    });

    it("holds a Household's pending reminders whose key starts with a prefix, soonest first", async () => {
      const unrelated = reminder("4d5e6f7a-8b9c-4d0e-8f1a-3b4c5d6e7f8a", alexAndSam, "important-date:%:2026-11-21", "2026-11-21T19:00:00.000Z");
      const repository = await saved(await makeRepository(), later, soonest, jordansAndRileys, unrelated);

      expect(await repository.pendingStartingWith(alexAndSam.id, "meeting:")).toEqual([soonest, later]);
      expect(await repository.pendingStartingWith(alexAndSam.id, "important-date:_")).toEqual([]);
    });

    it("takes reminders by id, handing each one out only once", async () => {
      const repository = await saved(await makeRepository(), soonest, later);

      const [first, second] = await Promise.all([
        repository.take([soonest.id]),
        repository.take([soonest.id]),
      ]);

      expect([...(first ?? []), ...(second ?? [])]).toEqual([soonest]);
      expect(await everyPending(repository)).toEqual([later]);
    });

    it("takes nothing when given no ids, or ids it no longer holds", async () => {
      const repository = await saved(await makeRepository(), soonest);

      expect(await repository.take([])).toEqual([]);
      expect(await repository.take([later.id])).toEqual([]);
      expect(await everyPending(repository)).toEqual([soonest]);
    });

    describe("a reminder sent once", () => {
      const sendsOnceUntil = new Date("2026-11-23T05:00:00.000Z");
      const once = { ...soonest, sendsOnceUntil };
      const sentOnce = async () => {
        const repository = await saved(await makeRepository(), once);
        await repository.take([once.id]);
        return repository;
      };

      it("isn't saved again, or cancelled, while it stays sent", async () => {
        const repository = await sentOnce();

        await saved(repository, once);
        await repository.cancelStartingWith(alexAndSam.id, "meeting:");
        await saved(repository, { ...once, id: later.id });

        expect(await everyPending(repository)).toEqual([]);
        expect(await repository.allFor(alexAndSam.id)).toEqual([]);
        expect(await repository.take([once.id, later.id])).toEqual([]);
      });

      it("is left alone by cancelling its key, and left out of pending reminders and the Households holding it", async () => {
        const repository = await sentOnce();

        await repository.cancel(alexAndSam.id, once.key);
        await saved(repository, once);

        expect(await repository.pendingStartingWith(alexAndSam.id, "meeting:")).toEqual([]);
        expect(await repository.householdsHolding(once.key)).toEqual(new Set());
      });

      it("goes with every reminder under its prefix when they are deleted, and nothing else does", async () => {
        const repository = await sentOnce();
        await saved(repository, later, jordansAndRileys);

        await repository.deleteStartingWith(alexAndSam.id, "meeting:");
        await saved(repository, once);

        expect(await everyPending(repository)).toEqual([jordansAndRileys, once]);
      });

      it("can be saved again once forgotten, or once its Household's reminders are deleted", async () => {
        const forgotten = await sentOnce();
        await forgotten.forgetSent(new Date(sendsOnceUntil.getTime() - 1));
        await saved(forgotten, once);
        expect(await everyPending(forgotten)).toEqual([]);
        await forgotten.forgetSent(sendsOnceUntil);
        await saved(forgotten, once);
        expect(await everyPending(forgotten)).toEqual([once]);

        const deleted = await sentOnce();
        await deleted.deleteFor(alexAndSam.id);
        await saved(deleted, once);
        expect(await everyPending(deleted)).toEqual([once]);
      });

      it("leaves a reminder without it free to be saved again after it's taken", async () => {
        const repository = await saved(await makeRepository(), soonest);
        await repository.take([soonest.id]);

        await saved(repository, soonest);

        expect(await everyPending(repository)).toEqual([soonest]);
      });
    });

    describe("a reminder it can't wholly read", () => {
      const withUnreadable = async (...unreadable: readonly [Reminder, UnreadablePart][]) => {
        const subject = await makeSubject([alexAndSam, jordanAndRiley]);
        await saved(subject.repository, jordansAndRileys);
        for (const [reminder, part] of unreadable) await subject.storeUnreadable(reminder, part);
        return subject.repository;
      };
      const linkUnreadable: StoredReminder = { ...soonest, notification: { ...soonest.notification, opens: "unreadable" } };
      const recipientsUnreadable: StoredReminder = { ...later, memberIds: "unreadable" };

      it("is due beside other Households' reminders, saying what it couldn't read", async () => {
        const repository = await withUnreadable([soonest, "link"], [later, "recipients"]);

        expect(await everyPending(repository)).toEqual([jordansAndRileys, linkUnreadable, recipientsUnreadable]);
      });

      it("is taken saying what it couldn't read", async () => {
        const repository = await withUnreadable([later, "recipients"]);

        expect(await repository.take([later.id, jordansAndRileys.id])).toEqual([jordansAndRileys, recipientsUnreadable]);
        expect(await everyPending(repository)).toEqual([]);
      });

      it("is read for its Household without its link, or left out when its recipients can't be read", async () => {
        const repository = await withUnreadable([soonest, "link"], [later, "recipients"]);
        const withoutLink = { ...soonest, notification: { title: soonest.notification.title, body: soonest.notification.body } };

        expect(await repository.allFor(alexAndSam.id)).toEqual([withoutLink]);
        expect(await repository.pendingStartingWith(alexAndSam.id, "meeting:")).toEqual([withoutLink]);
        expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordansAndRileys]);
      });

      it("leaves its Household's export whole for what can be read", async () => {
        const repository = await withUnreadable([soonest, "link"], [later, "recipients"]);
        const reminders = makeReminders({
          remindersRepository: repository,
          pushNotifier: makeFakePushNotifier(),
          idGenerator: makeFakeIdGenerator(),
          clock: makeFakeClock(whenAllAreDue),
        });

        expect(await reminders.householdData.exportHouseholdData(alexAndSam, alexIdentity)).toEqual([
          { key: soonest.key, memberIds: soonest.memberIds, dueAt: soonest.dueAt.toISOString(), title: "Kin", body: soonest.notification.body },
        ]);
      });

      it("is gone once given up, and can be saved again, while the others stay due", async () => {
        const repository = await withUnreadable([later, "recipients"]);

        await repository.giveUp([later.id]);
        await repository.giveUp([later.id]);
        expect(await everyPending(repository)).toEqual([jordansAndRileys]);

        await saved(repository, later);
        expect(await everyPending(repository)).toEqual([jordansAndRileys, later]);
      });
    });

    it("leaves a reminder sent once sent when it's given up", async () => {
      const once = { ...soonest, sendsOnceUntil: new Date("2026-11-23T05:00:00.000Z") };
      const repository = await saved(await makeRepository(), once);
      await repository.take([once.id]);

      await repository.giveUp([once.id]);
      await repository.giveUp([]);
      await saved(repository, once);

      expect(await everyPending(repository)).toEqual([]);
    });

    it("deletes a Household's reminders, again without complaint, and no other's", async () => {
      const repository = await saved(await makeRepository(), soonest, jordansAndRileys);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
      expect(await everyPending(repository)).toEqual([jordansAndRileys]);
    });
  });
};
