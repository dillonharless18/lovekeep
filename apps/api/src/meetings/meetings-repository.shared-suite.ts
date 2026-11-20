import { HouseholdId, MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Meeting } from "./core";
import type { MeetingsRepository } from "./ports";

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const jordanAndRileysId = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");

const meeting = (id: string, householdId: HouseholdId, startedAt: string): Meeting => ({
  id: MeetingId.parse(id),
  householdId,
  status: "in-progress",
  startedAt: new Date(startedAt),
});

const alexAndSamsMeeting = meeting("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", alexAndSamsId, "2026-11-20T17:00:00.000Z");
const jordanAndRileysMeeting = meeting("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e", jordanAndRileysId, "2026-11-20T16:00:00.000Z");

// The single description of how any MeetingsRepository behaves. Runs against
// the in-memory fake (fast suite) and Postgres (integration suite).
export const describeMeetingsRepository = (
  name: string,
  makeRepository: () => Promise<MeetingsRepository>,
) => {
  describe(`MeetingsRepository: ${name}`, () => {
    it("finds the Household's Meeting in progress, and only its own", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      expect(await repository.inProgressFor(alexAndSamsId)).toEqual(alexAndSamsMeeting);
      expect(await repository.inProgressFor(jordanAndRileysId)).toBeUndefined();
    });

    it("refuses a second Meeting in progress for a Household", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);

      const second = meeting("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f", alexAndSamsId, "2026-11-20T17:01:00.000Z");

      expect(await repository.add(second)).toEqual({ ok: false, error: "meeting-in-progress" });
      expect(await repository.allFor(alexAndSamsId)).toEqual([alexAndSamsMeeting]);
      expect(await repository.add(jordanAndRileysMeeting)).toEqual({ ok: true, value: undefined });
    });

    it("deletes a Household's Meetings, again without complaint, and no other's", async () => {
      const repository = await makeRepository();
      await repository.add(alexAndSamsMeeting);
      await repository.add(jordanAndRileysMeeting);

      await repository.deleteFor(alexAndSamsId);
      await repository.deleteFor(alexAndSamsId);

      expect(await repository.allFor(alexAndSamsId)).toEqual([]);
      expect(await repository.allFor(jordanAndRileysId)).toEqual([jordanAndRileysMeeting]);
    });
  });
};
