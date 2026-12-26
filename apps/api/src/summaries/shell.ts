import { err, ok, type MeetingId, type Result, type SummaryErrors, type SummaryView, type Transcript } from "@lovekeep/shared";
import type { ActionItemsRepository } from "../action-items/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { Meeting } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { Identity } from "../sessions/core";
import { shownSummary, toSummariesExport, toSummaryView, type MeetingSummary } from "./core";
import type { SummariesRepository } from "./ports";

export type SummariesDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly meetingsRepository: Pick<MeetingsRepository, "find">;
  readonly summariesRepository: SummariesRepository;
  readonly actionItemsRepository: Pick<ActionItemsRepository, "chosenOwners">;
};

type ShownSummary = { readonly meeting: Meeting; readonly summary: MeetingSummary };

export const makeSummariesHouseholdData = ({
  summariesRepository,
}: {
  readonly summariesRepository: Pick<SummariesRepository, "deleteFor" | "allFor">;
}) =>
  ({
    module: "summaries",
    deleteHouseholdData: async (household) => summariesRepository.deleteFor(household.id),
    exportHouseholdData: async (household) => toSummariesExport(await summariesRepository.allFor(household.id)),
  }) satisfies HouseholdDataOwner;

export const makeSummaries = (deps: SummariesDeps) => {
  const { householdsRepository, meetingsRepository, summariesRepository, actionItemsRepository } = deps;

  const loadSummary = async (
    identity: Identity,
    meetingId: MeetingId,
  ): Promise<Result<ShownSummary, SummaryErrors["get"]>> => {
    const household = await householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const meeting = await meetingsRepository.find(household.id, meetingId);
    if (!meeting) return err("meeting-not-found");
    const shown = shownSummary(meeting, await summariesRepository.find(household.id, meetingId));
    return shown.ok ? ok({ meeting, summary: shown.value }) : shown;
  };

  return {
    summaryFor: async (identity: Identity, meetingId: MeetingId): Promise<Result<SummaryView, SummaryErrors["get"]>> => {
      const loaded = await loadSummary(identity, meetingId);
      if (!loaded.ok) return loaded;
      const { meeting, summary } = loaded.value;
      return ok(toSummaryView(meeting, summary, await actionItemsRepository.chosenOwners(summary.householdId)));
    },

    transcriptFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<Transcript, SummaryErrors["getTranscript"]>> => {
      const loaded = await loadSummary(identity, meetingId);
      return loaded.ok ? ok(loaded.value.summary.transcript) : loaded;
    },

    householdData: makeSummariesHouseholdData(deps),
  };
};

export type Summaries = ReturnType<typeof makeSummaries>;
