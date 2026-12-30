import type { StartTranscriptionJobRequest, TranscribeClientConfig } from "@aws-sdk/client-transcribe";
import { Readable } from "node:stream";
import type { makeStandInS3 } from "../audio/stand-in-s3";
import type { Clock } from "../clock/ports";

type JobEnd = { readonly kind: "completes"; readonly output: string } | { readonly kind: "completes-without-output" } | { readonly kind: "fails" };
type StartedJob = { readonly outputKey: string; readonly endsAt: number; readonly end: JobEnd; readonly hasEnded: boolean };
type TranscribeRequest = { readonly operation: string; readonly input: Partial<StartTranscriptionJobRequest> };
type Answer = { readonly status: number; readonly body: object };

export const transcribeError = (name: string, message = name): Answer => ({ status: 400, body: { __type: name, Message: message } });

export const transcribeOutput = (spoken: readonly { readonly speaker: number; readonly text: string }[]) =>
  JSON.stringify({
    jobName: "a-job",
    accountId: "111122223333",
    results: {
      transcripts: [{ transcript: spoken.map(({ text }) => text).join(" ") }],
      speaker_labels: { channel_label: "ch_0", speakers: 2, segments: [] },
      items: [],
      audio_segments: spoken.map(({ speaker, text }, id) => ({
        id,
        transcript: text,
        start_time: `${id}.0`,
        end_time: `${id}.9`,
        speaker_label: `spk_${speaker}`,
        items: [],
      })),
    },
    status: "COMPLETED",
  });

const JOB_NAME = /^[0-9a-zA-Z._-]{1,200}$/;
const OUTPUT_KEY = /^[a-zA-Z0-9-_.!*'()/]{1,1024}$/;

export const makeStandInTranscribe = (
  { clock, s3, bucket }: { readonly clock: Pick<Clock, "now">; readonly s3: ReturnType<typeof makeStandInS3>; readonly bucket: string },
  answerInstead: (request: TranscribeRequest) => Answer | undefined = () => undefined,
) => {
  const jobs = new Map<string, StartedJob>();
  let jobsPaidFor = 0;
  let next: { readonly end: JobEnd; readonly takesMs: number } = { end: { kind: "fails" }, takesMs: 0 };

  const isWellFormed = ({ TranscriptionJobName = "", LanguageCode, OutputBucketName, OutputKey = "", Settings }: TranscribeRequest["input"]) =>
    JOB_NAME.test(TranscriptionJobName) &&
    LanguageCode === "en-US" &&
    OutputBucketName === bucket &&
    OUTPUT_KEY.test(OutputKey) &&
    Settings?.ShowSpeakerLabels === true &&
    Settings.MaxSpeakerLabels === 2;

  const start = (input: TranscribeRequest["input"]): Answer => {
    const { TranscriptionJobName: name = "", OutputKey = "", Media } = input;
    if (!isWellFormed(input)) return transcribeError("BadRequestException");
    if (jobs.has(name)) return transcribeError("ConflictException");
    const canReadMedia = s3.names().some((key) => Media?.MediaFileUri === `s3://${bucket}/${key}`);
    const outputKey = OutputKey.endsWith(".json") ? OutputKey : `${OutputKey}/${name}.json`;
    const end: JobEnd = canReadMedia ? next.end : { kind: "fails" };
    jobs.set(name, { outputKey, end, endsAt: clock.now().getTime() + next.takesMs, hasEnded: false });
    jobsPaidFor += 1;
    return { status: 200, body: { TranscriptionJob: { TranscriptionJobName: name, TranscriptionJobStatus: "IN_PROGRESS" } } };
  };

  const endIfDue = (name: string, job: StartedJob) => {
    if (job.hasEnded || clock.now().getTime() < job.endsAt) return job;
    if (job.end.kind === "completes") s3.put(job.outputKey, new TextEncoder().encode(job.end.output));
    const ended = { ...job, hasEnded: true };
    jobs.set(name, ended);
    return ended;
  };

  const get = (name: string, job: StartedJob): Answer => {
    const { hasEnded, end } = endIfDue(name, job);
    const ended = end.kind === "fails" ? "FAILED" : "COMPLETED";
    return { status: 200, body: { TranscriptionJob: { TranscriptionJobName: name, TranscriptionJobStatus: hasEnded ? ended : "IN_PROGRESS" } } };
  };

  const answer = ({ operation, input }: TranscribeRequest): Answer => {
    if (operation === "StartTranscriptionJob") return start(input);
    const name = input.TranscriptionJobName ?? "";
    const job = jobs.get(name);
    if (operation === "GetTranscriptionJob") return job ? get(name, job) : transcribeError("NotFoundException");
    if (operation !== "DeleteTranscriptionJob" || !job || !endIfDue(name, job).hasEnded) return transcribeError("BadRequestException");
    jobs.delete(name);
    return { status: 200, body: {} };
  };

  const requestHandler: TranscribeClientConfig["requestHandler"] = {
    handle: async ({ headers, body }: { readonly headers: Readonly<Record<string, string>>; readonly body: string }) => {
      const request = { operation: headers["x-amz-target"]?.split(".")[1] ?? "", input: JSON.parse(body) };
      const { status, body: sent } = answerInstead(request) ?? answer(request);
      return { response: { statusCode: status, headers: {}, body: Readable.from([Buffer.from(JSON.stringify(sent))]) } };
    },
  };

  return {
    requestHandler,
    nextJobs: (end: JobEnd, takesMs = 0) => {
      next = { end, takesMs };
    },
    jobNames: () => [...jobs.keys()],
    removeJobs: () => jobs.clear(),
    jobsPaidFor: () => jobsPaidFor,
  };
};
