import { DeleteObjectCommand, GetObjectCommand, S3Client, type S3ClientConfig } from "@aws-sdk/client-s3";
import {
  ConflictException,
  DeleteTranscriptionJobCommand,
  GetTranscriptionJobCommand,
  NotFoundException,
  StartTranscriptionJobCommand,
  TranscribeClient,
  type TranscribeClientConfig,
  type TranscriptionJob,
} from "@aws-sdk/client-transcribe";
import { err } from "@lovekeep/shared";
import { Readable } from "node:stream";
import { isMissing, withoutIds } from "../audio/s3-answers";
import type { Clock, Pause } from "../clock/ports";
import type { Transcriber, TranscriptionRequest } from "./ports";
import {
  afterMissingOutput,
  followUpOn,
  jobNameOf,
  outputKeyOf,
  recordingKeyOf,
  transcribeLanguages,
  transcriptFrom,
  type JobEnd,
  type JobOrigin,
  type TranscriptionJobState,
} from "./transcription-job";

export type TranscribeTranscriberConfig = {
  readonly region: string;
  readonly bucket: string;
  readonly audioKeyPrefix: string;
  readonly transcriptKeyPrefix: string;
  readonly jobNamePrefix: string;
  readonly patienceMs: number;
  readonly pollEveryMs: number;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly transcribeConnection?: Pick<TranscribeClientConfig, "credentials" | "requestHandler">;
  readonly s3Connection?: Pick<S3ClientConfig, "credentials" | "requestHandler">;
};

type TranscribeTranscriberDeps = { readonly clock: Clock; readonly pause: Pause };

type OutputDownload = { readonly kind: "read"; readonly output: string } | { readonly kind: "too-large" | "incomplete" };

const SPEAKERS_IN_A_COUPLE = 2;
const AWS_ANSWERS_WITHIN_MS = 30_000;
const LARGEST_OUTPUT_BYTES = 64 * 1024 * 1024;

const failureOf = (error: unknown) => {
  const { name } = withoutIds(error);
  return Object.assign(new Error(`Transcription failed: ${name}`), { name });
};

const stateOf = (job: TranscriptionJob | undefined): TranscriptionJobState => {
  if (!job?.TranscriptionJobStatus) throw new Error("Transcribe answered without the job's state");
  return job.TranscriptionJobStatus;
};

export const makeTranscribeTranscriber = (config: TranscribeTranscriberConfig, { clock, pause }: TranscribeTranscriberDeps): Transcriber => {
  const { region, bucket: Bucket, timeoutMs = AWS_ANSWERS_WITHIN_MS, maxOutputBytes = LARGEST_OUTPUT_BYTES } = config;
  const transcribeClient = new TranscribeClient({ region, ...config.transcribeConnection });
  const s3 = new S3Client({ region, ...config.s3Connection });

  const asking = async <Answer>(
    ask: (options: { readonly abortSignal: AbortSignal }) => Promise<Answer>,
    isNoAnswer: (error: unknown) => boolean = () => false,
  ): Promise<Answer | undefined> => {
    try {
      return await ask({ abortSignal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      if (isNoAnswer(error)) return undefined;
      throw failureOf(error);
    }
  };

  const currentStateOf = async (TranscriptionJobName: string): Promise<TranscriptionJobState> => {
    const found = await asking(
      (options) => transcribeClient.send(new GetTranscriptionJobCommand({ TranscriptionJobName }), options),
      (error) => error instanceof NotFoundException,
    );
    return found ? stateOf(found.TranscriptionJob) : "GONE";
  };

  const startOrFind = async (
    TranscriptionJobName: string,
    { recording, language }: TranscriptionRequest,
  ): Promise<{ readonly origin: JobOrigin; readonly state: TranscriptionJobState }> => {
    const start = new StartTranscriptionJobCommand({
      TranscriptionJobName,
      LanguageCode: transcribeLanguages[language],
      Media: { MediaFileUri: `s3://${Bucket}/${recordingKeyOf(config.audioKeyPrefix, recording)}` },
      OutputBucketName: Bucket,
      OutputKey: outputKeyOf(config.transcriptKeyPrefix, recording),
      Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: SPEAKERS_IN_A_COUPLE },
    });
    const started = await asking(
      (options) => transcribeClient.send(start, options),
      (error) => error instanceof ConflictException,
    );
    return started
      ? { origin: "started", state: stateOf(started.TranscriptionJob) }
      : { origin: "found", state: await currentStateOf(TranscriptionJobName) };
  };

  const followToEnd = async (jobName: string, state: TranscriptionJobState, until: Date): Promise<JobEnd> => {
    const followUp = followUpOn(state, clock.now(), until);
    if (followUp !== "wait") return followUp;
    await pause(config.pollEveryMs);
    return followToEnd(jobName, await currentStateOf(jobName), until);
  };

  const downloadOf = (Key: string) =>
    asking(async (options): Promise<OutputDownload> => {
      const { Body, ContentLength } = await s3.send(new GetObjectCommand({ Bucket, Key }), options);
      const isWithinLimit = ContentLength !== undefined && ContentLength <= maxOutputBytes;
      if (Body && isWithinLimit) return { kind: "read", output: await Body.transformToString() };
      if (Body instanceof Readable) Body.destroy();
      return { kind: Body && ContentLength !== undefined ? "too-large" : "incomplete" };
    }, isMissing);

  const transcriptAt = async (key: string) => {
    const download = await downloadOf(key);
    if (!download) return undefined;
    if (download.kind === "read") return transcriptFrom(download.output);
    if (download.kind === "too-large") return err("transcription-failed");
    throw new Error("S3 answered without a body or its size");
  };

  const deleteOutput = (Key: string) => asking((options) => s3.send(new DeleteObjectCommand({ Bucket, Key }), options));

  const deleteJob = (TranscriptionJobName: string) =>
    asking((options) => transcribeClient.send(new DeleteTranscriptionJobCommand({ TranscriptionJobName }), options));

  const deleteJobIfPossible = (jobName: string) => deleteJob(jobName).catch(() => undefined);

  const transcribeUntil = async (request: TranscriptionRequest, until: Date, hasStartedAgain = false): ReturnType<Transcriber["transcribe"]> => {
    const jobName = jobNameOf(config.jobNamePrefix, request.recording);
    const job = await startOrFind(jobName, request);
    const end = await followToEnd(jobName, job.state, until);
    if (end === "leave-running" || end === "job-gone") return err("transcription-unavailable");
    if (end === "job-failed") {
      await deleteJobIfPossible(jobName);
      return err("transcription-failed");
    }
    const outputKey = outputKeyOf(config.transcriptKeyPrefix, request.recording);
    const transcript = await transcriptAt(outputKey);
    if (!transcript) {
      await deleteJob(jobName);
      const next = afterMissingOutput(job.origin, hasStartedAgain);
      return next === "start-again" ? transcribeUntil(request, until, true) : err("transcription-unavailable");
    }
    if (!transcript.ok) return transcript;
    await deleteOutput(outputKey);
    await deleteJobIfPossible(jobName);
    return transcript;
  };

  return { transcribe: (request) => transcribeUntil(request, new Date(clock.now().getTime() + config.patienceMs)) };
};
