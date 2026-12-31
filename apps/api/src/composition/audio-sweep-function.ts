import { makeBlobAudioStore } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeAudioSweep } from "../meetings/audio-sweep";
import { makeAudioSweepFunction } from "../meetings/audio-sweep-function";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { connectDatabase } from "../postgres/database";
import type { StoredAudioFunctionConfig } from "./config";

export const composeAudioSweepFunction = (config: StoredAudioFunctionConfig) => {
  const db = connectDatabase({ kind: "url", url: config.databaseUrl });
  const sweep = makeAudioSweep({
    audioStore: makeBlobAudioStore(config.audioStorage, systemClock),
    householdsRepository: makePostgresHouseholdsRepository(db),
    meetingsRepository: makePostgresMeetingsRepository(db),
    clock: systemClock,
  });
  return { ...makeAudioSweepFunction(sweep), close: () => db.destroy() };
};
