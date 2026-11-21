import { HouseholdId, MemberId, ReminderId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Reminder } from "./core";
import type { RemindersRepository } from "./ports";

// Postgres needs both Households to exist before their reminders.
export const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
export const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const reminder = (id: string, householdId: HouseholdId, key: string, dueAt: string): Reminder => ({
  id: ReminderId.parse(id),
  householdId,
  key,
  memberIds: [alexId, samId],
  dueAt: new Date(dueAt),
  notification: { title: "Kin", body: `Reminder ${key}` },
});

const thisWeeks = reminder("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", alexAndSamsId, "meeting:2026-11-21", "2026-11-21T18:00:00.000Z");
const nextWeeks = reminder("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", alexAndSamsId, "meeting:2026-11-28", "2026-11-28T18:00:00.000Z");
const jordansAndRileys = reminder("3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f", jordanAndRileysId, "meeting:2026-11-21", "2026-11-21T17:00:00.000Z");

export const describeRemindersRepository = (
  name: string,
  makeRepository: () => Promise<RemindersRepository>,
) => {
  describe(`RemindersRepository: ${name}`, () => {
    it("holds every Household's reminders as pending, soonest first, with all they carry", async () => {
      const repository = await makeRepository();
      await repository.save(nextWeeks);
      await repository.save(jordansAndRileys);
      await repository.save(thisWeeks);

      expect(await repository.pending()).toEqual([jordansAndRileys, thisWeeks, nextWeeks]);
      expect(await repository.allFor(alexAndSamsId)).toEqual([thisWeeks, nextWeeks]);
    });

    it("replaces a Household's reminder saved again under the same key", async () => {
      const repository = await makeRepository();
      await repository.save(thisWeeks);
      await repository.save(jordansAndRileys);

      const moved = {
        ...thisWeeks,
        id: ReminderId.parse("4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f70"),
        dueAt: new Date("2026-11-22T18:00:00.000Z"),
      };
      await repository.save(moved);

      expect(await repository.allFor(alexAndSamsId)).toEqual([moved]);
      expect(await repository.allFor(jordanAndRileysId)).toEqual([jordansAndRileys]);
    });

    it("cancels a reminder by its key, again without complaint, and only in its Household", async () => {
      const repository = await makeRepository();
      await repository.save(thisWeeks);
      await repository.save(nextWeeks);
      await repository.save(jordansAndRileys);

      await repository.cancel(alexAndSamsId, thisWeeks.key);
      await repository.cancel(alexAndSamsId, thisWeeks.key);

      expect(await repository.pending()).toEqual([jordansAndRileys, nextWeeks]);
    });

    it("takes reminders by id, handing each one out only once", async () => {
      const repository = await makeRepository();
      await repository.save(thisWeeks);
      await repository.save(nextWeeks);

      const [first, second] = await Promise.all([
        repository.take([thisWeeks.id]),
        repository.take([thisWeeks.id]),
      ]);

      expect([...(first ?? []), ...(second ?? [])]).toEqual([thisWeeks]);
      expect(await repository.pending()).toEqual([nextWeeks]);
    });

    it("takes nothing when given no ids, or ids it no longer holds", async () => {
      const repository = await makeRepository();
      await repository.save(thisWeeks);

      expect(await repository.take([])).toEqual([]);
      expect(await repository.take([nextWeeks.id])).toEqual([]);
      expect(await repository.pending()).toEqual([thisWeeks]);
    });

    it("deletes a Household's reminders, again without complaint, and no other's", async () => {
      const repository = await makeRepository();
      await repository.save(thisWeeks);
      await repository.save(jordansAndRileys);

      await repository.deleteFor(alexAndSamsId);
      await repository.deleteFor(alexAndSamsId);

      expect(await repository.allFor(alexAndSamsId)).toEqual([]);
      expect(await repository.pending()).toEqual([jordansAndRileys]);
    });
  });
};
