import type { BedrockRuntimeClientConfig } from "@aws-sdk/client-bedrock-runtime";
import { Readable } from "node:stream";

export type ConverseCall = {
  readonly modelId: string;
  readonly system: string;
  readonly userMessage: string;
  readonly maxTokens: number;
  readonly temperature: number;
};
type Content = { readonly text: string } | { readonly reasoningContent: object };
type Message = { readonly role: string; readonly content: readonly Content[] };
type Answer =
  | { readonly kind: "replies"; readonly content: readonly Content[]; readonly stopReason: string }
  | { readonly kind: "refuses"; readonly status: number; readonly name: string; readonly message: string; readonly retryAfterMs: number }
  | { readonly kind: "answers"; readonly body: object }
  | { readonly kind: "never-answers" | "stalls" };
type HttpRequest = { readonly method: string; readonly path: string; readonly body: string };
type ConverseBody = {
  readonly system: readonly { readonly text: string }[];
  readonly messages: readonly Message[];
  readonly inferenceConfig: { readonly maxTokens: number; readonly temperature: number };
};

const CONVERSE = /^\/model\/([^/]+)\/converse$/;

export const replying = (text: string, stopReason = "end_turn"): Answer => ({ kind: "replies", content: [{ text }], stopReason });

export const refusing = (status: number, name: string, message = name, retryAfterMs = 0): Answer => ({
  kind: "refuses",
  status,
  name,
  message,
  retryAfterMs,
});

const textOf = (blocks: readonly Content[]) => blocks.map((block) => ("text" in block ? block.text : "")).join("");

const callIn = ({ path, body }: HttpRequest, modelId: string): ConverseCall => {
  const { system, messages, inferenceConfig }: ConverseBody = JSON.parse(body);
  if (messages.length !== 1 || messages[0]?.role !== "user") throw new Error(`Not one message from the user: ${path}`);
  return { modelId: decodeURIComponent(modelId), system: textOf(system), userMessage: textOf(messages[0].content), ...inferenceConfig };
};

const onAbort = (signal: AbortSignal | undefined, react: () => void) => signal?.addEventListener("abort", react, { once: true });

const cutShortBy = (signal: AbortSignal | undefined) => {
  const body = new Readable({ read: () => undefined });
  body.push('{"output":');
  onAbort(signal, () => body.push(null));
  return body;
};

const sent = (statusCode: number, body: object, headers: Readonly<Record<string, string>> = {}) => ({
  response: { statusCode, headers, body: Readable.from([Buffer.from(JSON.stringify(body))]) },
});

export const makeStandInBedrock = (answer: (call: ConverseCall) => Answer) => {
  let calls: readonly ConverseCall[] = [];
  let leftOpen = 0;

  const leaveOpenUntilAborted = (signal: AbortSignal | undefined) => {
    leftOpen += 1;
    onAbort(signal, () => {
      leftOpen -= 1;
    });
  };

  const requestHandler: BedrockRuntimeClientConfig["requestHandler"] = {
    handle: async (request: HttpRequest, { abortSignal }: { readonly abortSignal?: AbortSignal } = {}) => {
      const [, modelId] = CONVERSE.exec(request.path) ?? [];
      if (request.method !== "POST" || !modelId) return sent(404, { message: "Not a Converse call" }, { "x-amzn-errortype": "UnknownOperationException" });
      const call = callIn(request, modelId);
      calls = [...calls, call];
      const answered = answer(call);
      switch (answered.kind) {
        case "replies":
          return sent(200, {
            output: { message: { role: "assistant", content: answered.content } },
            stopReason: answered.stopReason,
            usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
            metrics: { latencyMs: 1 },
          });
        case "refuses":
          return sent(
            answered.status,
            { message: answered.message },
            { "x-amzn-errortype": answered.name, "x-amz-retry-after": String(answered.retryAfterMs) },
          );
        case "answers":
          return sent(200, answered.body);
        case "stalls":
          leaveOpenUntilAborted(abortSignal);
          return { response: { statusCode: 200, headers: {}, body: cutShortBy(abortSignal) } };
        case "never-answers":
          leaveOpenUntilAborted(abortSignal);
          return new Promise<never>((_, reject) => {
            onAbort(abortSignal, () => reject(Object.assign(new Error("Request aborted"), { name: "AbortError" })));
          });
      }
    },
  };

  return { requestHandler, calls: () => calls, callsLeftOpen: () => leftOpen };
};
