import { systemClock } from "../clock/system-clock";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { connectDatabase } from "../postgres/database";
import { makeDispatchFunction } from "../reminders/dispatch-function";
import type { RemindersFunctionConfig } from "./config";
import { composeRemindersOnPostgres } from "./postgres-reminders";
import { reminderDispatchOf } from "./reminder-dispatch";

export const composeRemindersFunction = (config: RemindersFunctionConfig) => {
  const db = connectDatabase({ kind: "url", url: config.databaseUrl });
  const parts = composeRemindersOnPostgres(db, config, {
    householdsRepository: makePostgresHouseholdsRepository(db),
    deviceTokensRepository: makePostgresDeviceTokensRepository(db),
    idGenerator: makeCryptoIdGenerator(),
    clock: systemClock,
  });
  return makeDispatchFunction(parts.reminders, reminderDispatchOf(parts));
};
