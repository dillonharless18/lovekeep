import { DEV_IDENTITY_TOKENS } from "@kin/shared";
import { systemClock } from "../clock/system-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeHouseholds } from "../households/shell";
import { householdDataOwners } from "./household-data-owners";
import type { ServerDeps } from "../http/server";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { makeFakeCalendarInviteSender } from "../scheduling/fake-calendar-invite-sender";
import { makeFakeMeetingSchedulesRepository } from "../scheduling/fake-meeting-schedules-repository";
import { makeScheduling } from "../scheduling/shell";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeCryptoTokenGenerator } from "../sessions/crypto-token-generator";
import { makeSessions } from "../sessions/shell";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeTopics } from "../topics/shell";

// Every port faked and in memory: local app development and the end-to-end
// smoke test need no Postgres or cloud services. Sign in with a dev identity
// token (Apple's or Google's), then set up a Household as a new user would.
// Calendar invites land in the fake's in-memory calendars, never in anyone's
// inbox.
export const composeWithFakes = (): ServerDeps => {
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
  // The real time: schedules, Meetings and exports follow it.
  const clock = systemClock;
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository: makeFakeMeetingSchedulesRepository(),
    calendarInviteSender: makeFakeCalendarInviteSender(),
    clock,
  });
  const meetings = makeMeetings({
    householdsRepository,
    meetingsRepository: makeFakeMeetingsRepository(),
    idGenerator,
    clock,
  });

  const topics = makeTopics({
    households: householdsRepository,
    topicsRepository: makeFakeTopicsRepository(),
    idGenerator,
    clock,
  });

  return {
    sessions,
    households: makeHouseholds({
      householdsRepository,
      idGenerator,
      clock,
      dataOwners: householdDataOwners({ sessions, topics, scheduling, meetings }),
    }),
    topics,
    scheduling,
    meetings,
  };
};
