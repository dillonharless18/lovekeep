import { err, ok, type MeetingErrors, type MeetingView, type Result } from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import { startUnscheduledMeeting, toMeetingsExport, toMeetingView } from "./core";
import type { MeetingsRepository } from "./ports";

export type MeetingsDeps = {
  // Finds the signed-in person's Household.
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly meetingsRepository: MeetingsRepository;
  readonly idGenerator: Pick<IdGenerator, "newMeetingId">;
  readonly clock: Clock;
};

// The Meeting started, or the one already in progress that it joined.
export type StartedMeeting = {
  readonly meeting: MeetingView;
  readonly joined: boolean;
};

export const makeMeetings = (deps: MeetingsDeps) => {
  const { householdsRepository, meetingsRepository, idGenerator, clock } = deps;

  return {
    // Starts a Meeting now, whether or not the schedule has one, or joins the
    // one already in progress.
    startUnscheduledMeetingFor: async (
      identity: Identity,
    ): Promise<Result<StartedMeeting, MeetingErrors["start"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");

      const start = startUnscheduledMeeting({
        inProgress: await meetingsRepository.inProgressFor(household.id),
        id: idGenerator.newMeetingId(),
        householdId: household.id,
        now: clock.now(),
      });
      if (start.kind === "join") return ok({ meeting: toMeetingView(start.meeting), joined: true });

      const added = await meetingsRepository.add(start.meeting);
      if (added.ok) return ok({ meeting: toMeetingView(start.meeting), joined: false });
      // Another phone started one first: join it.
      const raced = await meetingsRepository.inProgressFor(household.id);
      if (!raced) throw new Error("A Meeting was in progress, then wasn't");
      return ok({ meeting: toMeetingView(raced), joined: true });
    },

    householdData: {
      module: "meetings",
      deleteHouseholdData: (household) => meetingsRepository.deleteFor(household.id),
      exportHouseholdData: async (household) =>
        toMeetingsExport(await meetingsRepository.allFor(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type Meetings = ReturnType<typeof makeMeetings>;
