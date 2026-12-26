import { MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { processingLease, type Meeting } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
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

const meetingsSummarized: readonly Meeting[] = [alexAndSamsFirst, alexAndSamsSecond, jordanAndRileys];

const summarizingLease = processingLease(new Date("2026-11-27T18:00:00.000Z"));

export const storeMeetingsBeingSummarized = async (meetingsRepository: MeetingsRepository) => {
  for (const meeting of meetingsSummarized) {
    await meetingsRepository.add(meeting);
    await meetingsRepository.startProcessing(meeting.householdId, meeting.id, summarizingLease);
  }
};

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

export type SummariesRepositorySubject = {
  readonly meetingsRepository: MeetingsRepository;
  readonly repository: SummariesRepository;
  readonly deleteHousehold: (household: Household) => Promise<void>;
};

export const describeSummariesRepository = (name: string, makeSubject: () => Promise<SummariesRepositorySubject>) => {
  const makeRepository = async () => (await makeSubject()).repository;
  const saved = async (repository: SummariesRepository, ...summaries: readonly MeetingSummary[]) => {
    for (const summary of summaries) {
      const result = await repository.save(summary, summarizingLease);
      if (!result.ok) throw new Error(result.error);
    }
    return repository;
  };

  describe(`SummariesRepository: ${name}`, () => {
    it("finds a Meeting's saved Summary and Transcript, only within the Meeting's Household", async () => {
      const repository = await makeRepository();

      await saved(repository, firstSummary);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(firstSummary);
      expect(await repository.find(jordanAndRiley.id, alexAndSamsFirst.id)).toBeUndefined();
      expect(await repository.find(alexAndSam.id, alexAndSamsSecond.id)).toBeUndefined();
    });

    it("keeps the first Summary saved for a Meeting, so saving it again, under any Household, changes nothing", async () => {
      const repository = await saved(await makeRepository(), firstSummary);

      expect(await repository.save(emptySummary, summarizingLease)).toEqual({ ok: true, value: undefined });
      const underAnotherHousehold = { ...emptySummary, householdId: jordanAndRiley.id };
      expect(await repository.save(underAnotherHousehold, summarizingLease)).toEqual({ ok: true, value: undefined });
      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(firstSummary);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([]);
    });

    it("saves a Summary with nothing in it", async () => {
      const repository = await makeRepository();

      await saved(repository, emptySummary);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toEqual(emptySummary);
    });

    it("lists a Household's Summaries in the order they were made, and only its own", async () => {
      const repository = await saved(await makeRepository(), secondSummary, jordanAndRileysSummary, firstSummary);

      expect(await repository.allFor(alexAndSam.id)).toEqual([firstSummary, secondSummary]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordanAndRileysSummary]);
    });

    it("lists the ActionItems of a Household's summarized Meetings, each with its Meeting, and only its own", async () => {
      const { repository, meetingsRepository } = await makeSubject();
      await saved(repository, secondSummary, jordanAndRileysSummary, firstSummary);
      const endSummarized = (meeting: Meeting) =>
        meetingsRepository.endProcessing(meeting.householdId, meeting.id, summarizingLease, { status: "summarized" });
      await endSummarized(alexAndSamsSecond);
      await endSummarized(jordanAndRileys);

      const ofFirst = {
        meetingId: alexAndSamsFirst.id,
        startedAt: alexAndSamsFirst.startedAt,
        actionItems: firstSummary.actionItems,
      };
      const ofSecond = {
        meetingId: alexAndSamsSecond.id,
        startedAt: alexAndSamsSecond.startedAt,
        actionItems: secondSummary.actionItems,
      };
      expect(await repository.actionItemsFor(alexAndSam.id)).toEqual([ofSecond]);

      await endSummarized(alexAndSamsFirst);

      expect(new Set(await repository.actionItemsFor(alexAndSam.id))).toEqual(new Set([ofFirst, ofSecond]));
    });

    it("deletes a Household's Summaries, again without complaint, and no other's", async () => {
      const repository = await saved(await makeRepository(), firstSummary, jordanAndRileysSummary);

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordanAndRileysSummary]);
    });

    it("drops a Household's Summaries along with the Household, and no other's", async () => {
      const { repository, deleteHousehold } = await makeSubject();
      await saved(repository, firstSummary, jordanAndRileysSummary);

      await deleteHousehold(alexAndSam);

      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toBeUndefined();
      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([jordanAndRileysSummary]);
    });

    it("refuses to keep a Summary for a Household that's gone", async () => {
      const { repository, deleteHousehold } = await makeSubject();
      await deleteHousehold(alexAndSam);

      expect(await repository.save(firstSummary, summarizingLease)).toEqual({ ok: false, error: "household-gone" });
      expect(await repository.save(jordanAndRileysSummary, summarizingLease)).toEqual({ ok: true, value: undefined });
      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
    });

    it("refuses a Summary from a run whose lease no longer holds the Meeting, storing nothing", async () => {
      const repository = await makeRepository();
      const anotherRunsLease = processingLease(summarizingLease.until);

      expect(await repository.save(firstSummary, anotherRunsLease)).toEqual({ ok: false, error: "lease-lost" });
      expect(await repository.find(alexAndSam.id, alexAndSamsFirst.id)).toBeUndefined();
    });

    it("refuses a Summary that names a Meeting of another Household", async () => {
      const repository = await makeRepository();

      const saved = await repository.save({ ...jordanAndRileysSummary, meetingId: alexAndSamsFirst.id }, summarizingLease);

      expect(saved).toEqual({ ok: false, error: "household-gone" });
      expect(await repository.allFor(jordanAndRiley.id)).toEqual([]);
      expect(await repository.allFor(alexAndSam.id)).toEqual([]);
    });
  });
};
