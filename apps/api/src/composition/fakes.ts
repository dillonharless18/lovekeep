import { DEV_IDENTITY_TOKENS } from "@kin/shared";
import { systemClock } from "../clock/system-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholds } from "../households/shell";
import type { Composition } from "./composition";
import { householdDataOwners } from "./household-data-owners";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakePushNotifier } from "../reminders/fake-push-notifier";
import { makeFakeRemindersRepository } from "../reminders/fake-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakeInviteSendLedger } from "../scheduling/fake-invite-send-ledger";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makeScheduling } from "../scheduling/shell";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeSessions } from "../sessions/shell";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";

export const composeWithFakes = (): Composition => {
  const identityVerifier = makeFakeIdentityVerifier();
  identityVerifier.register(DEV_IDENTITY_TOKENS.apple, { provider: "apple", subject: "dev-user" });
  identityVerifier.register(DEV_IDENTITY_TOKENS.google, {
    provider: "google",
    subject: "dev-google-user",
  });

  const sessions = makeSessions({
    identityVerifier,
    // Real random tokens: this backend can be reachable from the local
    // network, where sequential fake tokens would be guessable.
    tokenGenerator: makeCryptoTokenGenerator(),
    sessionsRepository: makeFakeSessionsRepository(),
  });
  const householdsRepository = makeFakeHouseholdsRepository();
  const idGenerator = makeFakeIdGenerator();
  const clock = systemClock;
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository: makeFakeMeetingSchedulesRepository(),
    calendarInviteSender: makeFakeCalendarInviteSender(),
    inviteSendLedger: makeFakeInviteSendLedger(),
    clock,
  });
  const meetingsRepository = makeFakeMeetingsRepository();
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository,
    idGenerator,
    clock,
  });

  const topics = makeTopics({
    householdsRepository,
    meetingsRepository,
    topicsRepository: makeFakeTopicsRepository(),
    idGenerator,
    clock,
  });
  const reminders = makeReminders({
    remindersRepository: makeFakeRemindersRepository(),
    pushNotifier: makeFakePushNotifier(),
    idGenerator,
    clock,
  });

  return {
    sessions,
    households: makeHouseholds({
      householdsRepository,
      idGenerator,
      clock,
      dataOwners: householdDataOwners({ sessions, topics, scheduling, meetings, reminders }),
    }),
    topics,
    scheduling,
    meetings,
    reminders,
  };
};
