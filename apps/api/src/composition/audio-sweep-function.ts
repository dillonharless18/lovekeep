import { makeBlobAudioStore } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makeAudioSweepFunction } from "../meetings/audio-sweep-function";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { connectDatabase } from "../postgres/database";
import { makeStorageQueueWorkQueue } from "../work-queue/storage-queue-work-queue";
import type { AudioSweepFunctionConfig } from "./config";

export const composeAudioSweepFunction = (config: AudioSweepFunctionConfig) => {
  const db = connectDatabase(config.databaseUrl);
  const meetings = makeMeetings({
    householdsRepository: makePostgresHouseholdsRepository(db),
    meetingsRepository: makePostgresMeetingsRepository(db),
    audioStore: makeBlobAudioStore(config.audioStorage, systemClock),
    workQueue: makeStorageQueueWorkQueue(config.workQueue),
    idGenerator: makeCryptoIdGenerator(),
    clock: systemClock,
  });
  return makeAudioSweepFunction(meetings);
};
