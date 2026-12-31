import { makePostgresActionItemsRepository } from "../action-items/postgres-action-items-repository";
import { makeActionItems } from "../action-items/shell";
import { makeAgenda } from "../agenda/shell";
import { makeBlobAudioStore, type BlobAudioStoreConfig } from "../audio/blob-audio-store";
import { systemClock } from "../clock/system-clock";
import { makePostgresDeviceTokensRepository } from "../devices/postgres-device-tokens-repository";
import { makeDevices } from "../devices/shell";
import { noSubscriptionsEntitlementProvider } from "../entitlements/no-subscriptions-entitlement-provider";
import { makeCryptoJoinCodeGenerator } from "../households/crypto-join-code-generator";
import { makeHouseholdInvites } from "../households/household-invites-shell";
import { makePostgresHouseholdAccessRepository } from "../households/postgres-household-access-repository";
import { makePostgresHouseholdInvitesRepository } from "../households/postgres-household-invites-repository";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import { makeHouseholds } from "../households/shell";
import type { Composition } from "./composition";
import type { CalendarInvitesConfig } from "./config";
import { householdDataOwners } from "./household-data-owners";
import { householdTimeZoneFollowers } from "./household-time-zone-followers";
import { composeRemindersOnPostgres } from "./postgres-reminders";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { connectDatabase, type DatabaseConnection } from "../postgres/database";
import { checkSchemaBeforeStarting } from "../postgres/schema";
import { makePostgresRequestCounter } from "../request-limits/postgres-request-counter";
import { makeRequestLimits } from "../request-limits/shell";
import { makeAppleIdentityVerifier } from "../sessions/apple-identity-verifier";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeGoogleIdentityVerifier } from "../sessions/google-identity-verifier";
import { makeIdentityVerifierByProvider } from "../sessions/identity-verifier-by-provider";
import { makePostgresSessionsRepository } from "../sessions/postgres-sessions-repository";
import { makeSessions } from "../sessions/shell";
import { makeAzureCalendarInviteSender } from "../scheduling/azure-calendar-invite-sender";
import { makePostgresInviteSendLedger } from "../scheduling/postgres-invite-send-ledger";
import { makeScheduling } from "../scheduling/shell";
import { makePostgresSummariesRepository } from "../summaries/postgres-summaries-repository";
import { makeSummaries } from "../summaries/shell";
import { makePostgresTopicsRepository } from "../topics/postgres-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeStorageQueueWorkQueue, type StorageQueueWorkQueueConfig } from "../work-queue/storage-queue-work-queue";

export const composeWithPostgres = async (config: {
  readonly database: DatabaseConnection;
  readonly appleAudiences: readonly string[];
  readonly googleAudiences: readonly string[];
  readonly calendarInvites: CalendarInvitesConfig;
  readonly hashingKey: string;
  readonly audioStorage: BlobAudioStoreConfig;
  readonly workQueue: StorageQueueWorkQueueConfig;
  readonly expoAccessToken?: string;
}): Promise<Composition & { readonly close: () => Promise<void> }> => {
  const db = connectDatabase(config.database);
  await checkSchemaBeforeStarting(db);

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
  const { reminders, preMeetingReminders, importantDates, meetingSchedulesRepository, importantDatesRepository } =
    composeRemindersOnPostgres(db, config, { householdsRepository, deviceTokensRepository, idGenerator, clock });
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeAzureCalendarInviteSender(config.calendarInvites),
    inviteSendLedger: makePostgresInviteSendLedger(db, config.hashingKey),
    preMeetingReminders,
    clock,
  });
  const meetingsRepository = makePostgresMeetingsRepository(db);
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore: makeBlobAudioStore(config.audioStorage, clock),
    workQueue: makeStorageQueueWorkQueue(config.workQueue),
    entitlementProvider: noSubscriptionsEntitlementProvider,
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

  const devices = makeDevices({ households: householdsRepository, deviceTokensRepository, clock });
  const summariesRepository = makePostgresSummariesRepository(db);
  const actionItemsRepository = makePostgresActionItemsRepository(db);
  const summaries = makeSummaries({ householdsRepository, meetingsRepository, summariesRepository, actionItemsRepository });
  const actionItems = makeActionItems({
    householdsRepository,
    summariesRepository,
    actionItemsRepository,
    idGenerator,
    clock,
  });

  const householdInvitesRepository = makePostgresHouseholdInvitesRepository(db);
  const householdInvites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository,
    joinCodeGenerator: makeCryptoJoinCodeGenerator(),
    idGenerator,
    clock,
  });

  return {
    close: () => db.destroy(),
    dispatchesRemindersInProcess: false,
    sessions,
    households: makeHouseholds({
      householdsRepository,
      householdAccessRepository: makePostgresHouseholdAccessRepository(db),
      householdInvitesRepository,
      meetingsRepository,
      idGenerator,
      clock,
      dataOwners: householdDataOwners({
        topics,
        scheduling,
        summaries,
        actionItems,
        meetings,
        reminders,
        importantDates,
        devices,
        householdInvites,
      }),
      timeZoneFollowers: householdTimeZoneFollowers({ scheduling, importantDates }),
    }),
    topics,
    scheduling,
    meetings,
    summaries,
    actionItems,
    reminders,
    preMeetingReminders,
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
    requestLimits: makeRequestLimits({
      requestCounter: makePostgresRequestCounter(db, config.hashingKey),
      clock,
    }),
  };
};
