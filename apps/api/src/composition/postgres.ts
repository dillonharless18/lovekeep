import { makeAgenda } from "../agenda/shell";
import { makeBlobAudioStore, type BlobAudioStoreConfig } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import { makeDevices } from "../devices/shell";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeHouseholds } from "../households/shell";
import type { Composition } from "./composition";
import type { CalendarInvitesConfig } from "./config";
import { householdDataOwners } from "./household-data-owners";
import { householdTimeZoneFollowers } from "./household-time-zone-followers";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makePostgresImportantDatesRepository } from "../important-dates/postgres-important-dates-repository";
import { makeImportantDates } from "../important-dates/shell";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { connectDatabase, migrateToLatest } from "../postgres/database";
import { makeExpoPushNotifier } from "../reminders/expo-push-notifier";
import { makePostgresRemindersRepository } from "../reminders/postgres-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeAzureCalendarInviteSender } from "../scheduling/azure-calendar-invite-sender";
import { makePostgresInviteSendLedger } from "../scheduling/postgres-invite-send-ledger";
import { makePostgresMeetingSchedulesRepository } from "../scheduling/postgres-meeting-schedules-repository";
import { makeScheduling } from "../scheduling/shell";
import { makeAppleIdentityVerifier } from "../sessions/apple-identity-verifier";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeGoogleIdentityVerifier } from "../sessions/google-identity-verifier";
import { makeIdentityVerifierByProvider } from "../sessions/identity-verifier-by-provider";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makeSessions } from "../sessions/shell";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeStorageQueueWorkQueue, type StorageQueueWorkQueueConfig } from "../work-queue/storage-queue-work-queue";

export const composeWithPostgres = async (config: {
  readonly databaseUrl: string;
  readonly appleAudiences: readonly string[];
  readonly googleAudiences: readonly string[];
  readonly calendarInvites: CalendarInvitesConfig;
  readonly audioStorage: BlobAudioStoreConfig;
  readonly workQueue: StorageQueueWorkQueueConfig;
  readonly expoAccessToken?: string;
}): Promise<Composition> => {
  const db = connectDatabase(config.databaseUrl);
  await migrateToLatest(db);

  const sessions = makeSessions({
    identityVerifier: makeIdentityVerifierByProvider({
      apple: makeAppleIdentityVerifier({ audiences: config.appleAudiences }),
      google: makeGoogleIdentityVerifier({ audiences: config.googleAudiences }),
    }),
    tokenGenerator: makeCryptoTokenGenerator(),
    sessionsRepository: makePostgresSessionsRepository(db),
  });
  const householdsRepository = makePostgresHouseholdsRepository(db);
  const idGenerator = makeCryptoIdGenerator();
  const clock = systemClock;
  const deviceTokensRepository = makePostgresDeviceTokensRepository(db);
  const reminders = makeReminders({
    remindersRepository: makePostgresRemindersRepository(db),
    pushNotifier: makeExpoPushNotifier({
      deviceTokens: deviceTokensRepository,
      clock,
      ...(config.expoAccessToken ? { accessToken: config.expoAccessToken } : {}),
    }),
    idGenerator,
    clock,
  });
  const meetingSchedulesRepository = makePostgresMeetingSchedulesRepository(db);
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeAzureCalendarInviteSender(config.calendarInvites),
    inviteSendLedger: makePostgresInviteSendLedger(db, config.calendarInvites.ledgerKey),
    reminders,
    clock,
  });
  const meetingsRepository = makePostgresMeetingsRepository(db);
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore: makeBlobAudioStore(config.audioStorage, clock),
    workQueue: makeStorageQueueWorkQueue(config.workQueue),
    idGenerator,
    clock,
  });

  const topicsRepository = makePostgresTopicsRepository(db);
  const topics = makeTopics({
    householdsRepository,
    meetingsRepository,
    topicsRepository,
    idGenerator,
    clock,
  });

  const importantDatesRepository = makePostgresImportantDatesRepository(db);
  const importantDates = makeImportantDates({
    households: householdsRepository,
    importantDatesRepository,
    reminders,
    idGenerator,
    clock,
  });

  const devices = makeDevices({ households: householdsRepository, deviceTokensRepository, clock });

  return {
    sessions,
    households: makeHouseholds({
      householdsRepository,
      idGenerator,
      clock,
      dataOwners: householdDataOwners({ sessions, topics, scheduling, meetings, reminders, importantDates, devices }),
      timeZoneFollowers: householdTimeZoneFollowers({ scheduling, importantDates }),
    }),
    topics,
    scheduling,
    meetings,
    reminders,
    agenda: makeAgenda({
      householdsRepository,
      topicsRepository,
      importantDatesRepository,
      meetingsRepository,
      meetingSchedulesRepository,
      clock,
    }),
    importantDates,
    devices,
  };
};
