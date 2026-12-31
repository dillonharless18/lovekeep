import { makeBlobAudioStore } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { connectDatabase } from "../postgres/database";
import { makeProcessing } from "../processing/shell";
import { unavailableMeetingAnalyzer } from "../processing/unavailable-meeting-analyzer";
import { unavailableTranscriber } from "../processing/unavailable-transcriber";
import { makePostgresRemindersRepository } from "../reminders/postgres-reminders-repository";
import { makeReminderSchedule } from "../reminders/shell";
import { makePostgresSummariesRepository } from "../summaries/postgres-summaries-repository";
import { handleQueuedWork } from "../work-queue/handle-queued-work";
import type { StoredAudioFunctionConfig } from "./config";

export const composeWorkFunction = (config: StoredAudioFunctionConfig) => {
  const db = connectDatabase({ kind: "url", url: config.databaseUrl });
  const idGenerator = makeCryptoIdGenerator();
  const processing = makeProcessing({
    householdsRepository: makePostgresHouseholdsRepository(db),
    meetingsRepository: makePostgresMeetingsRepository(db),
    summariesRepository: makePostgresSummariesRepository(db),
    audioStore: makeBlobAudioStore(config.audioStorage, systemClock),
    transcriber: unavailableTranscriber,
    meetingAnalyzer: unavailableMeetingAnalyzer,
    reminders: makeReminderSchedule({ remindersRepository: makePostgresRemindersRepository(db), idGenerator }),
    idGenerator,
    clock: systemClock,
  });
  return { handle: handleQueuedWork(processing.processMeeting), close: () => db.destroy() };
};
