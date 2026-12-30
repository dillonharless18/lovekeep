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
  readonly transcribeConnection?: Pick<TranscribeClientConfig, "credentials" | "requestHandler">;
  readonly s3Connection?: Pick<S3ClientConfig, "credentials" | "requestHandler">;
};

type TranscribeTranscriberDeps = { readonly clock: Clock; readonly pause: Pause };

const SPEAKERS_IN_A_COUPLE = 2;

const failureOf = (error: unknown) => {
  const { name } = withoutIds(error);
  return Object.assign(new Error(`Transcription failed: ${name}`), { name });
};

const asking = async <Answer>(work: () => Promise<Answer>): Promise<Answer> => {
  try {
    return await work();
  } catch (error) {
    throw failureOf(error);
  }
};

const stateOf = (job: TranscriptionJob | undefined): TranscriptionJobState => {
  if (!job?.TranscriptionJobStatus) throw new Error("Transcribe answered without the job's state");
  return job.TranscriptionJobStatus;
};

export const makeTranscribeTranscriber = (config: TranscribeTranscriberConfig, { clock, pause }: TranscribeTranscriberDeps): Transcriber => {
  const { region, bucket: Bucket } = config;
  const transcribeClient = new TranscribeClient({ region, ...config.transcribeConnection });
  const s3 = new S3Client({ region, ...config.s3Connection });

  const currentStateOf = async (TranscriptionJobName: string): Promise<TranscriptionJobState> => {
    try {
      const { TranscriptionJob } = await transcribeClient.send(new GetTranscriptionJobCommand({ TranscriptionJobName }));
      return stateOf(TranscriptionJob);
    } catch (error) {
      if (error instanceof NotFoundException) return "GONE";
      throw failureOf(error);
    }
  };

  const startOrFind = async (
    TranscriptionJobName: string,
    { recording, language }: TranscriptionRequest,
  ): Promise<{ readonly origin: JobOrigin; readonly state: TranscriptionJobState }> => {
    try {
      const { TranscriptionJob } = await transcribeClient.send(
        new StartTranscriptionJobCommand({
          TranscriptionJobName,
          LanguageCode: transcribeLanguages[language],
          Media: { MediaFileUri: `s3://${Bucket}/${recordingKeyOf(config.audioKeyPrefix, recording)}` },
          OutputBucketName: Bucket,
          OutputKey: outputKeyOf(config.transcriptKeyPrefix, recording),
          Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: SPEAKERS_IN_A_COUPLE },
        }),
      );
      return { origin: "started", state: stateOf(TranscriptionJob) };
    } catch (error) {
      if (error instanceof ConflictException) return { origin: "found", state: await currentStateOf(TranscriptionJobName) };
      throw failureOf(error);
    }
  };

  const followToEnd = async (jobName: string, state: TranscriptionJobState, until: Date): Promise<JobEnd> => {
    const followUp = followUpOn(state, clock.now(), until);
    if (followUp !== "wait") return followUp;
    await pause(config.pollEveryMs);
    return followToEnd(jobName, await currentStateOf(jobName), until);
  };

  const outputAt = async (Key: string): Promise<string | undefined> => {
    try {
      const { Body } = await s3.send(new GetObjectCommand({ Bucket, Key }));
      return await Body?.transformToString();
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw failureOf(error);
    }
  };

  const deleteOutput = (Key: string) => asking(() => s3.send(new DeleteObjectCommand({ Bucket, Key })));

  const deleteJob = (TranscriptionJobName: string) =>
    asking(() => transcribeClient.send(new DeleteTranscriptionJobCommand({ TranscriptionJobName })));

  const deleteJobIfPossible = (jobName: string) => deleteJob(jobName).catch(() => undefined);

  const transcribeUntil = async (request: TranscriptionRequest, until: Date): ReturnType<Transcriber["transcribe"]> => {
    const jobName = jobNameOf(config.jobNamePrefix, request.recording);
    const job = await startOrFind(jobName, request);
    const end = await followToEnd(jobName, job.state, until);
    if (end === "leave-running" || end === "job-gone") return err("transcription-unavailable");
    if (end === "job-failed") {
      await deleteJobIfPossible(jobName);
      return err("transcription-failed");
    }
    const outputKey = outputKeyOf(config.transcriptKeyPrefix, request.recording);
    const output = await outputAt(outputKey);
    if (output === undefined) {
      await deleteJob(jobName);
      return afterMissingOutput(job.origin) === "start-again" ? transcribeUntil(request, until) : err("transcription-unavailable");
    }
    await deleteOutput(outputKey);
    await deleteJobIfPossible(jobName);
    return transcriptFrom(output);
  };

  return { transcribe: (request) => transcribeUntil(request, new Date(clock.now().getTime() + config.patienceMs)) };
};
