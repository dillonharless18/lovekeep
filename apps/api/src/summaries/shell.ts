import { err, ok, type MeetingId, type Result, type SummaryErrors, type SummaryView, type Transcript } from "@kin/shared";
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
};

type ShownSummary = { readonly meeting: Meeting; readonly summary: MeetingSummary };

export const makeSummaries = ({ householdsRepository, meetingsRepository, summariesRepository }: SummariesDeps) => {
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
      return loaded.ok ? ok(toSummaryView(loaded.value.meeting, loaded.value.summary)) : loaded;
    },

    transcriptFor: async (
      identity: Identity,
      meetingId: MeetingId,
    ): Promise<Result<Transcript, SummaryErrors["getTranscript"]>> => {
      const loaded = await loadSummary(identity, meetingId);
      return loaded.ok ? ok(loaded.value.summary.transcript) : loaded;
    },

    householdData: {
      module: "summaries",
      deleteHouseholdData: async (household) => summariesRepository.deleteFor(household.id),
      exportHouseholdData: async (household) => toSummariesExport(await summariesRepository.allFor(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type Summaries = ReturnType<typeof makeSummaries>;
