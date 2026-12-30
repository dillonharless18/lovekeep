import {
  BedrockRuntimeClient,
  ConverseCommand,
  type BedrockRuntimeClientConfig,
  type ConverseCommandInput,
  type ConverseCommandOutput,
} from "@aws-sdk/client-bedrock-runtime";
import { withoutIds } from "../audio/s3-answers";
import { analysisFrom, analysisPromptFor, type ModelReply } from "./model-analysis";
import type { MeetingAnalyzer } from "./ports";

export type BedrockMeetingAnalyzerConfig = {
  readonly region: string;
  readonly modelId: string;
  readonly timeoutMs?: number;
  readonly maxOutputTokens?: number;
  readonly connection?: Pick<BedrockRuntimeClientConfig, "credentials" | "requestHandler">;
};

const BEDROCK_ANSWERS_WITHIN_MS = 120_000;
const LONGEST_REPLY_TOKENS = 8_000;

const failureNamed = (name: string) => Object.assign(new Error(`Meeting analysis failed: ${name}`), { name });

const replyIn = ({ output, stopReason }: ConverseCommandOutput): ModelReply => {
  if (!output?.message || !stopReason) throw new Error("Bedrock answered without a message or its stop reason");
  return { text: (output.message.content ?? []).map(({ text = "" }) => text).join(""), stopReason };
};

export const makeBedrockMeetingAnalyzer = (config: BedrockMeetingAnalyzerConfig): MeetingAnalyzer => {
  const { region, modelId, timeoutMs = BEDROCK_ANSWERS_WITHIN_MS, maxOutputTokens = LONGEST_REPLY_TOKENS } = config;
  const client = new BedrockRuntimeClient({ region, ...config.connection });

  const converse = async (input: ConverseCommandInput) => {
    const abortSignal = AbortSignal.timeout(timeoutMs);
    try {
      return await client.send(new ConverseCommand(input), { abortSignal });
    } catch (error) {
      // The SDK reports a reply the deadline cut short as a SyntaxError in its JSON, so the signal is asked first.
      throw failureNamed(withoutIds(abortSignal.aborted ? abortSignal.reason : error).name);
    }
  };

  return {
    analyze: async (request) => {
      const { system, meeting } = analysisPromptFor(request);
      const answer = await converse({
        modelId,
        system: [{ text: system }],
        messages: [{ role: "user", content: [{ text: meeting }] }],
        inferenceConfig: { maxTokens: maxOutputTokens, temperature: 0 },
      });
      return analysisFrom(replyIn(answer));
    },
  };
};
