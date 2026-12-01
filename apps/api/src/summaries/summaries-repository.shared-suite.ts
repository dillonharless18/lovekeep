import { MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Meeting } from "../meetings/core";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { summaryFixture } from "../testing/summaries";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

const uploadedMeeting = (id: string, householdId: Meeting["householdId"], startedAt: string): Meeting => ({
  id: MeetingId.parse(id),
  householdId,
  status: "uploaded",
  startedAt: new Date(startedAt),
});

const alexAndSamsFirst = uploadedMeeting("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", alexAndSam.id, "2026-11-20T17:00:00.000Z");
const alexAndSamsSecond = uploadedMeeting("7d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a", alexAndSam.id, "2026-11-27T17:00:00.000Z");
const jordanAndRileys = uploadedMeeting("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e", jordanAndRiley.id, "2026-11-20T16:00:00.000Z");

export const meetingsSummarized: readonly Meeting[] = [alexAndSamsFirst, alexAndSamsSecond, jordanAndRileys];

const firstSummary = summaryFixture(alexAndSamsFirst, "2026-11-20T18:00:00.000Z", 1);
const secondSummary = summaryFixture(alexAndSamsSecond, "2026-11-27T18:00:00.000Z", 2);
const jordanAndRileysSummary = summaryFixture(jordanAndRileys, "2026-11-20T17:00:00.000Z", 3);

const emptySummary: MeetingSummary = {
  ...firstSummary,
  transcript: { segments: [] },
  decisions: [],
  actionItems: [],
  memories: [],
};

export const describeSummariesRepository = (name: string, makeRepository: () => Promise<SummariesRepository>) => {
  describe(`SummariesRepository: ${name}`, () => {
    it("finds a Meeting's saved Summary and Transcript, only within the Meeting's Household", async () => {
      const repository = await makeRepository();

      await repository.save(firstSummary);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(firstSummary);
      expect(await repository.find(jordanAndRiley.id, alexAndSamsFirst.id)).toBeUndefined();
      expect(await repository.find(alexAndSam.id, alexAndSamsSecond.id)).toBeUndefined();
    });

    it("keeps the first Summary saved for a Meeting, so saving it again changes nothing", async () => {
      const repository = await makeRepository();

      await repository.save(firstSummary);
      await repository.save(emptySummary);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(firstSummary);
    });

    it("saves a Summary with nothing in it", async () => {
      const repository = await makeRepository();

      await repository.save(emptySummary);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(emptySummary);
    });

    it("lists a Household's Summaries in the order they were made, and only its own", async () => {
      const repository = await makeRepository();
      await repository.save(secondSummary);
      await repository.save(jordanAndRileysSummary);
      await repository.save(firstSummary);

      expect(await repository.allFor(alexAndSam.id)).toEqual([firstSummary, secondSummary]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordanAndRileysSummary]);
    });

    it("deletes a Household's Summaries, again without complaint, and no other's", async () => {
      const repository = await makeRepository();
      await repository.save(firstSummary);
      await repository.save(jordanAndRileysSummary);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordanAndRileysSummary]);
    });
  });
};
