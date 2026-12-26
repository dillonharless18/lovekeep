import { err, ok, type AgendaErrors, type AgendaView, type PhoneId, type Result } from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import { phoneOf } from "../meetings/held-on";
import type { HouseholdsRepository } from "../households/ports";
import type { ImportantDatesRepository } from "../important-dates/ports";
import type { MeetingsRepository } from "../meetings/ports";
import type { MeetingSchedulesRepository } from "../scheduling/ports";
import type { Identity } from "../sessions/core";
import type { TopicsRepository } from "../topics/ports";
import { buildAgenda } from "./core";

export type AgendaDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly topicsRepository: Pick<TopicsRepository, "topicsOf">;
  readonly importantDatesRepository: Pick<ImportantDatesRepository, "importantDatesOf">;
  readonly meetingsRepository: Pick<MeetingsRepository, "latestFor" | "latestConsentedFor">;
  readonly meetingSchedulesRepository: Pick<MeetingSchedulesRepository, "find">;
  readonly clock: Clock;
};

export const makeAgenda = (deps: AgendaDeps) => ({
  previewAgendaFor: async (identity: Identity, phoneId?: PhoneId): Promise<Result<AgendaView, AgendaErrors["preview"]>> => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const [topics, importantDates, latestMeeting, latestConsentedMeeting, schedule] = await Promise.all([
      deps.topicsRepository.topicsOf(household.id),
      deps.importantDatesRepository.importantDatesOf(household.id),
      deps.meetingsRepository.latestFor(household.id),
      deps.meetingsRepository.latestConsentedFor(household.id),
      deps.meetingSchedulesRepository.find(household.id),
    ]);
    return ok(
      buildAgenda({
        topics,
        importantDates,
        latestMeeting,
        latestConsentedMeeting,
        recurrence: schedule?.recurrence,
        timeZone: household.timeZone,
        phone: phoneOf(household, identity, phoneId),
        members: household.members,
        now: deps.clock.now(),
      }),
    );
  },
});

export type Agenda = ReturnType<typeof makeAgenda>;
