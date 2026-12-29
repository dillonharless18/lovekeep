import { DEV_IDENTITY_TOKENS, DEV_UNTRANSCRIBABLE_AUDIO, UPLOAD_SLOT_LIFETIME_MS } from "@lovekeep/shared";
import { makeFakeActionItemsRepository } from "../action-items/fake-action-items-repository";
import { makeActionItems } from "../action-items/shell";
import { makeAgenda } from "../agenda/shell";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { fakeAudioUploadRoutes } from "../http/fake-audio-uploads";
import { systemClock } from "../clock/system-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { makeDevices } from "../devices/shell";
import { makeCryptoJoinCodeGenerator } from "../households/crypto-join-code-generator";
import { makeFakeHouseholdAccessRepository } from "../households/fake-household-access-repository";
import { makeFakeHouseholdInvitesRepository } from "../households/fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholdInvites } from "../households/household-invites-shell";
import { makeHouseholds } from "../households/shell";
import type { Composition } from "./composition";
import { householdDataOwners } from "./household-data-owners";
import { householdTimeZoneFollowers } from "./household-time-zone-followers";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeImportantDatesRepository } from "../important-dates/fake-important-dates-repository";
import { makeImportantDates } from "../important-dates/shell";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeFakeRequestCounter } from "../request-limits/fake-request-counter";
import { makeRequestLimits } from "../request-limits/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "../scheduling/fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makePreMeetingReminders } from "../scheduling/pre-meeting-reminders";
import { makeScheduling } from "../scheduling/shell";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeSessions } from "../sessions/shell";
import { makeFakeSummariesRepository } from "../summaries/fake-summaries-repository";
import { makeSummaries } from "../summaries/shell";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";
import { makeFakeWorkQueue } from "../work-queue/fake-work-queue";
import { makeFakeMeetingAnalyzer } from "../processing/fake-meeting-analyzer";
import { makeFakeTranscriber } from "../processing/fake-transcriber";
import { makeProcessing } from "../processing/shell";
import { sampleAnalysis, sampleTranscript } from "./sample-meeting";

export const composeWithFakes = (options: { readonly audioSlotOrigin: () => string }): Composition => {
  const identityVerifier = makeFakeIdentityVerifier();
  identityVerifier.register(DEV_IDENTITY_TOKENS.apple, { provider: "apple", subject: "dev-user" });
  identityVerifier.register(DEV_IDENTITY_TOKENS.google, {
    provider: "google",
    subject: "dev-google-user",
  });

  const tokensUnguessableOnTheLocalNetwork = makeCryptoTokenGenerator();
  const sessionsRepository = makeFakeSessionsRepository();
  const sessions = makeSessions({
    identityVerifier,
    tokenGenerator: tokensUnguessableOnTheLocalNetwork,
    sessionsRepository,
  });
  const householdsRepository = makeFakeHouseholdsRepository();
  const idGenerator = makeFakeIdGenerator();
  const clock = systemClock;
  const reminders = makeReminders({
    remindersRepository: makeFakeRemindersRepository(),
    pushNotifier: makeFakePushNotifier(),
    idGenerator,
    clock,
  });
  const meetingSchedulesRepository = makeFakeMeetingSchedulesRepository();
  const preMeetingReminders = makePreMeetingReminders({
    householdsRepository,
    meetingSchedulesRepository,
    reminders,
    clock,
  });
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeFakeCalendarInviteSender(),
    inviteSendLedger: makeFakeInviteSendLedger(),
    preMeetingReminders,
    clock,
  });
  const meetingsRepository = makeFakeMeetingsRepository();
  const audioStore = makeFakeAudioStore(clock, { slotOrigin: options.audioSlotOrigin });
  const summariesRepository = makeFakeSummariesRepository({ meetingsRepository });
  const transcriber = makeFakeTranscriber(audioStore.readThrough);
  transcriber.answers("en", sampleTranscript);
  transcriber.cantMakeOut(DEV_UNTRANSCRIBABLE_AUDIO);
  const meetingAnalyzer = makeFakeMeetingAnalyzer();
  meetingAnalyzer.answers("en", sampleAnalysis);
  const processing = makeProcessing({
    householdsRepository,
    meetingsRepository,
    summariesRepository,
    audioStore,
    transcriber,
    meetingAnalyzer,
    reminders,
    idGenerator,
    clock,
  });
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    audioStore,
    workQueue: makeFakeWorkQueue(processing.processMeeting),
    entitlementProvider: makeFakeEntitlementProvider({ unlisted: "active" }),
    idGenerator,
    clock,
  });

  const topicsRepository = makeFakeTopicsRepository({ householdsRepository });
  const topics = makeTopics({
    householdsRepository,
    meetingsRepository,
    topicsRepository,
    idGenerator,
    clock,
  });

  const importantDatesRepository = makeFakeImportantDatesRepository();
  const importantDates = makeImportantDates({
    households: householdsRepository,
    importantDatesRepository,
    reminders,
    idGenerator,
    clock,
  });

  const deviceTokensRepository = makeFakeDeviceTokensRepository({ householdsRepository });
  const devices = makeDevices({
    households: householdsRepository,
    deviceTokensRepository,
    clock,
  });

  const actionItemsRepository = makeFakeActionItemsRepository({ householdsRepository });
  const summaries = makeSummaries({ householdsRepository, meetingsRepository, summariesRepository, actionItemsRepository });
  const actionItems = makeActionItems({
    householdsRepository,
    summariesRepository,
    actionItemsRepository,
    idGenerator,
    clock,
  });

  const householdInvitesRepository = makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository });
  const householdInvites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository,
    joinCodeGenerator: makeCryptoJoinCodeGenerator(),
    idGenerator,
    clock,
  });

  return {
    dispatchesRemindersInProcess: true,
    sessions,
    householdInvites,
    households: makeHouseholds({
      householdsRepository,
      householdAccessRepository: makeFakeHouseholdAccessRepository({
        householdsRepository,
        householdInvitesRepository,
        topicsRepository,
        deviceTokensRepository,
        sessionsRepository,
      }),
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
    requestLimits: makeRequestLimits({ requestCounter: makeFakeRequestCounter(), clock }),
    extraRoutes: fakeAudioUploadRoutes(audioStore),
    requestTimeoutMs: UPLOAD_SLOT_LIFETIME_MS,
  };
};
