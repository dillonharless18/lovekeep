import { makeFakeActionItemsRepository } from "../action-items/fake-action-items-repository";
import type { Household } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { processingLease } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";
import { makeSummaries } from "./shell";

export const summariesExportSection: ExportSectionContract = { empty: [] };

export const summariesOwnerSubject = (repositories: {
  readonly householdsRepository: HouseholdsRepository;
  readonly meetingsRepository: MeetingsRepository;
  readonly summariesRepository: SummariesRepository;
}): HouseholdDataOwnerSubject => {
  const { householdsRepository, meetingsRepository, summariesRepository } = repositories;
  const idGenerator = makeFakeIdGenerator();
  const summarizedAt = new Date("2026-11-20T18:00:00Z");

  return {
    owner: makeSummaries({ ...repositories, actionItemsRepository: makeFakeActionItemsRepository(repositories) }).householdData,
    privateEntries: "none",
    keepDataFor: async (household: Household) => {
      await householdsRepository.create(household);
      const meetingId = idGenerator.newMeetingId();
      await meetingsRepository.add({ id: meetingId, householdId: household.id, status: "uploaded", startedAt: summarizedAt });
      const lease = processingLease(summarizedAt);
      await meetingsRepository.startProcessing(household.id, meetingId, lease);
      const summary: MeetingSummary = {
        householdId: household.id,
        meetingId,
        summarizedAt,
        transcript: { segments: [{ speaker: "Speaker 1", text: "Let's visit Asheville in the spring." }] },
        decisions: [{ id: idGenerator.newDecisionId(), text: "Visit Asheville in the spring" }],
        actionItems: [{ id: idGenerator.newActionItemId(), text: "Book the cabin", owner: null, dueOn: null }],
        memories: [{ id: idGenerator.newMemoryId(), text: "Wants to visit Asheville", kind: "intention" }],
      };
      const saved = await summariesRepository.save(summary, lease);
      if (!saved.ok) throw new Error(saved.error);
    },
    holdsDataFor: async (household) => (await summariesRepository.allFor(household.id)).length > 0,
  };
};
