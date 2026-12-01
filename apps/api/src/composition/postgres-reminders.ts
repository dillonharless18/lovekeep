import type { Kysely } from "kysely";
import type { Clock } from "../clock/ports";
import type { DeviceTokensRepository } from "../devices/ports";
import type { HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import { makePostgresImportantDatesRepository } from "../important-dates/postgres-important-dates-repository";
import { makeImportantDates } from "../important-dates/shell";
import type { Database } from "../postgres/database";
import { makeExpoPushNotifier } from "../reminders/expo-push-notifier";
import { makePostgresRemindersRepository } from "../reminders/postgres-reminders-repository";
import { makeReminders } from "../reminders/shell";
import { makeAzureCalendarInviteSender } from "../scheduling/azure-calendar-invite-sender";
import { makePostgresInviteSendLedger } from "../scheduling/postgres-invite-send-ledger";
import { makePostgresMeetingSchedulesRepository } from "../scheduling/postgres-meeting-schedules-repository";
import { makePreMeetingReminders } from "../scheduling/pre-meeting-reminders";
import { makeScheduling } from "../scheduling/shell";
import type { CalendarInvitesConfig } from "./config";

export type RemindersOnPostgresConfig = {
  readonly calendarInvites: CalendarInvitesConfig;
  readonly expoAccessToken?: string;
};

export const composeRemindersOnPostgres = (
  db: Kysely<Database>,
  config: RemindersOnPostgresConfig,
  shared: {
    readonly householdsRepository: HouseholdsRepository;
    readonly deviceTokensRepository: DeviceTokensRepository;
    readonly idGenerator: IdGenerator;
    readonly clock: Clock;
  },
) => {
  const { householdsRepository, deviceTokensRepository, idGenerator, clock } = shared;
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
  const preMeetingReminders = makePreMeetingReminders({
    householdsRepository,
    meetingSchedulesRepository,
    reminders,
    clock,
  });
  const scheduling = makeScheduling({
    householdsRepository,
    meetingSchedulesRepository,
    calendarInviteSender: makeAzureCalendarInviteSender(config.calendarInvites),
    inviteSendLedger: makePostgresInviteSendLedger(db, config.calendarInvites.ledgerKey),
    preMeetingReminders,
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
  return {
    reminders,
    preMeetingReminders,
    scheduling,
    importantDates,
    meetingSchedulesRepository,
    importantDatesRepository,
  };
};
