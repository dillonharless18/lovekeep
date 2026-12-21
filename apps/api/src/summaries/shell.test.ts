import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { processingLease, type Meeting } from "../meetings/core";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { alexAndSam, alexIdentity as alex, jordanAndRiley, jordanIdentity as jordan } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { makeSummaries } from "./shell";

const alexAndSamsMeeting: Meeting = {
  id: firstMeetingId,
  householdId: alexAndSam.id,
  status: "uploaded",
  startedAt: new Date("2026-11-20T17:00:00.000Z"),
};
const itsSummary = summaryFixture(alexAndSamsMeeting, "2026-11-20T18:00:00.000Z", 1);
const lease = processingLease(new Date("2026-11-20T17:30:00.000Z"));

const setUp = async (options: { readonly households?: readonly Household[]; readonly ended?: "summarized" | "failed" | undefined }) => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const summariesRepository = makeFakeSummariesRepository({ meetingsRepository });
  await meetingsRepository.add(alexAndSamsMeeting);
  if (options.ended) {
    await meetingsRepository.startProcessing(alexAndSam.id, alexAndSamsMeeting.id, lease);
    if (options.ended === "summarized") await summariesRepository.save(itsSummary, lease);
    const end = options.ended === "summarized" ? { status: options.ended } : { status: options.ended, reason: "analysis-failed" as const };
    await meetingsRepository.endProcessing(alexAndSam.id, alexAndSamsMeeting.id, lease, end);
  }
  return makeSummaries({
    householdsRepository: makeFakeHouseholdsRepository(options.households ?? [alexAndSam, jordanAndRiley]),
    meetingsRepository,
    summariesRepository,
  });
};

describe("summaryFor", () => {
  it("gives a summarized Meeting's Decisions, ActionItems and Memories, with when it started", async () => {
    const summaries = await setUp({ ended: "summarized" });

    expect(await summaries.summaryFor(alex, alexAndSamsMeeting.id)).toEqual({
      ok: true,
      value: {
        meetingId: alexAndSamsMeeting.id,
        startedAt: "2026-11-20T17:00:00.000Z",
        decisions: itsSummary.decisions,
        actionItems: itsSummary.actionItems,
        memories: itsSummary.memories,
      },
    });
  });

  it.each([undefined, "failed"] as const)("refuses a Meeting not summarized, here ended %s", async (ended) => {
    const summaries = await setUp({ ended });

    expect(await summaries.summaryFor(alex, alexAndSamsMeeting.id)).toEqual({ ok: false, error: "not-summarized" });
  });

  it("refuses another Household's Meeting as not found", async () => {
    const summaries = await setUp({ ended: "summarized" });

    expect(await summaries.summaryFor(jordan, alexAndSamsMeeting.id)).toEqual({ ok: false, error: "meeting-not-found" });
  });

  it("refuses before the Household is set up", async () => {
    const summaries = await setUp({ households: [] });

    expect(await summaries.summaryFor(alex, alexAndSamsMeeting.id)).toEqual({ ok: false, error: "household-not-set-up" });
  });
});

describe("transcriptFor", () => {
  it("gives a summarized Meeting's Transcript", async () => {
    const summaries = await setUp({ ended: "summarized" });

    expect(await summaries.transcriptFor(alex, alexAndSamsMeeting.id)).toEqual({ ok: true, value: itsSummary.transcript });
  });

  it("refuses a Meeting not summarized yet, and another Household's", async () => {
    const summaries = await setUp({});

    expect(await summaries.transcriptFor(alex, alexAndSamsMeeting.id)).toEqual({ ok: false, error: "not-summarized" });
    expect(await summaries.transcriptFor(jordan, alexAndSamsMeeting.id)).toEqual({ ok: false, error: "meeting-not-found" });
  });
});
