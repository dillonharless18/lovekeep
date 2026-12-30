import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, samId } from "../testing/households";
import { makeBedrockMeetingAnalyzer, type BedrockMeetingAnalyzerConfig } from "./bedrock-meeting-analyzer";
import type { AnalysisRequest } from "./ports";
import { makeStandInBedrock, refusing, replying } from "./stand-in-bedrock";

const MODEL = "a-vendor.a-model-v1:0";
const SAID = "I'll book the cabin in Asheville by Friday.";

const request: AnalysisRequest = {
  transcript: { segments: [{ speaker: "Speaker 2", text: SAID }] },
  members: alexAndSam.members.map(({ id, name }) => ({ id, name })),
  language: "en",
  meetingDate: "2027-01-10",
};

const analysis = {
  decisions: [],
  actionItems: [{ text: "Sam books the cabin", owner: { kind: "member", memberId: samId }, dueOn: "2027-01-15" }],
  memories: [],
};
const analyzed = { ok: true, value: analysis };
const failed = { ok: false, error: "analysis-failed" };
const notes = replying(JSON.stringify(analysis));

type Connection = NonNullable<BedrockMeetingAnalyzerConfig["connection"]>;
type Settings = Pick<BedrockMeetingAnalyzerConfig, "timeoutMs" | "maxOutputTokens"> & Pick<Connection, "credentials">;

const TEST_CREDENTIALS = { accessKeyId: "test-key", secretAccessKey: "test-secret" };

const setUp = (answer: Parameters<typeof makeStandInBedrock>[0], { credentials = TEST_CREDENTIALS, ...settings }: Settings = {}) => {
  const bedrock = makeStandInBedrock(answer);
  const analyzer = makeBedrockMeetingAnalyzer({
    region: "us-east-1",
    modelId: MODEL,
    connection: { credentials, requestHandler: bedrock.requestHandler },
    ...settings,
  });
  return { bedrock, run: () => analyzer.analyze(request) };
};

const modelsAsked = (bedrock: ReturnType<typeof makeStandInBedrock>) => bedrock.calls().map(({ modelId }) => modelId);

const errorFrom = (run: () => Promise<unknown>) =>
  run().then(
    () => undefined,
    (thrown: unknown) => thrown,
  );

describe("the Bedrock Meeting analyzer", () => {
  it("answers with the analysis the model wrote", async () => {
    const { run } = setUp(() => notes);

    expect(await run()).toEqual(analyzed);
  });

  it("asks the model in its settings, with the instructions apart from what was said, and with nothing left to chance", async () => {
    const { bedrock, run } = setUp(() => notes);

    await run();

    expect(bedrock.calls()).toEqual([
      {
        modelId: MODEL,
        system: expect.stringContaining("Reply with one JSON object"),
        userMessage: expect.stringContaining(`Speaker 2: ${SAID}`),
        maxTokens: 8_000,
        temperature: 0,
      },
    ]);
    expect(bedrock.calls()[0]?.system).not.toContain(SAID);
  });

  it("lets a setting change how long a reply may be", async () => {
    const { bedrock, run } = setUp(() => notes, { maxOutputTokens: 1_234 });

    await run();

    expect(bedrock.calls()).toMatchObject([{ maxTokens: 1_234 }]);
  });

  it("reads a reply that comes in pieces, passing over the model's reasoning", async () => {
    const text = JSON.stringify(analysis);
    const content = [{ reasoningContent: { reasoningText: { text: "Hmm." } } }, { text: text.slice(0, 20) }, { text: text.slice(20) }];
    const { run } = setUp(() => ({ kind: "replies", content, stopReason: "end_turn" }));

    expect(await run()).toEqual(analyzed);
  });

  it.each([
    ["isn't an analysis", replying("I can't help with that.")],
    ["was cut off at the length limit", replying(JSON.stringify(analysis), "max_tokens")],
    ["has no text", { kind: "replies", content: [], stopReason: "end_turn" } as const],
  ])("answers failed when the reply %s, asking once and no other model", async (_, reply) => {
    const { bedrock, run } = setUp(() => reply);

    expect(await run()).toEqual(failed);
    expect(modelsAsked(bedrock)).toEqual([MODEL]);
  });

  it.each([
    ["AccessDeniedException", 403],
    ["ValidationException", 400],
    ["ResourceNotFoundException", 404],
  ])("fails with only the error's name when Bedrock refuses with %s, and asks no other model", async (name, status) => {
    const { bedrock, run } = setUp(({ userMessage }) => refusing(status, name, `refused for ${alexId}: ${userMessage}`));

    const error = await errorFrom(run);

    expect(error).toMatchObject({ name, message: `Meeting analysis failed: ${name}` });
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toMatch(new RegExp(`${alexId}|Asheville|Sam`));
    expect(modelsAsked(bedrock)).toEqual([MODEL]);
  });

  // AbortSignal.timeout runs on real time, which no fake timer moves.
  const timeoutMs = 20;
  const wellPastTheDeadlineMs = 50 * timeoutMs;

  it.each([
    ["never answers", { kind: "never-answers" } as const],
    ["starts an answer and stalls", { kind: "stalls" } as const],
  ])("gives up at its deadline on a Bedrock that %s, leaving no call open", async (_, answer) => {
    const { bedrock, run } = setUp(() => answer, { timeoutMs });

    await expect(run()).rejects.toMatchObject({ name: "TimeoutError", message: "Meeting analysis failed: TimeoutError" });
    expect(bedrock.callsLeftOpen()).toBe(0);
  });

  it("gives up at its deadline on a Bedrock that asks it to wait too long before a retry", async () => {
    const { run } = setUp(() => refusing(429, "ThrottlingException", "slow down", wellPastTheDeadlineMs), { timeoutMs });

    await expect(run()).rejects.toMatchObject({ name: "TimeoutError", message: "Meeting analysis failed: TimeoutError" });
  });

  it("gives up at its deadline while it is still waiting for credentials, having sent nothing", async () => {
    const credentials = () => new Promise<never>(() => undefined);
    const { bedrock, run } = setUp(() => ({ kind: "never-answers" }), { timeoutMs, credentials });

    await expect(run()).rejects.toMatchObject({ name: "TimeoutError", message: "Meeting analysis failed: TimeoutError" });
    expect(bedrock.calls()).toEqual([]);
  });

  it.each([
    ["a message", { stopReason: "end_turn" }],
    ["its stop reason", { output: { message: { role: "assistant", content: [{ text: JSON.stringify(analysis) }] } } }],
  ])("says so when Bedrock answers without %s, instead of calling it a failed analysis", async (_, body) => {
    const { run } = setUp(() => ({ kind: "answers", body }));

    await expect(run()).rejects.toThrow("Bedrock answered without a message or its stop reason");
  });
});
