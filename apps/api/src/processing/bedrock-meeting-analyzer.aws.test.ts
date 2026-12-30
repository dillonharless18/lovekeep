import { describe, expect, it } from "vitest";
import { makeBedrockMeetingAnalyzer } from "./bedrock-meeting-analyzer";
import { decideEvaluatedModel } from "./evaluation/evaluated-model";
import { evaluationMeetings } from "./evaluation/meetings";
import { scoreAnalysis } from "./evaluation/score";

const decision = decideEvaluatedModel(process.env);

const DEADLINE_MS = 120_000;
const TEST_TIMEOUT_MS = DEADLINE_MS + 30_000;

describe.skipIf(decision.kind === "refuse")("on real Bedrock, a paid service (runs only with LOVEKEEP_AWS_TEST_SUMMARY_MODEL and AWS_REGION set)", () => {
  it("analyzes a made-up Meeting into a Meeting analysis that finds something and gives jobs only to its Members", async () => {
    const [meeting] = evaluationMeetings;
    if (decision.kind === "refuse" || !meeting) throw new Error("No model or no Meeting to run with");
    const analyzer = makeBedrockMeetingAnalyzer({ ...decision.model, timeoutMs: DEADLINE_MS });
    const startedAt = performance.now();

    const analyzed = await analyzer.analyze(meeting.request);

    const seconds = ((performance.now() - startedAt) / 1_000).toFixed(1);
    if (!analyzed.ok) throw new Error(`${analyzed.error} after ${seconds} seconds`);
    const { decisions, actionItems, memories } = analyzed.value;
    const everyMemberOwnerIsInTheMeeting = actionItems.every(
      ({ owner }) => owner?.kind !== "member" || meeting.request.members.some(({ id }) => id === owner.memberId),
    );
    const { found, extraItems } = scoreAnalysis(meeting, analyzed.value);
    console.info(
      `Bedrock took ${seconds} seconds: ${decisions.length} Decisions, ${actionItems.length} ActionItems, ${memories.length} Memories; ${found.right} of ${found.of} expected, ${extraItems} extra`,
    );
    expect(everyMemberOwnerIsInTheMeeting).toBe(true);
    expect(found.right).toBeGreaterThan(0);
  }, TEST_TIMEOUT_MS);
});
