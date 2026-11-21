import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import type { Identity } from "../sessions/core";
import type { TopicsRepository } from "./ports";
import { makeTopics } from "./shell";

export const topicsExportSection: ExportSectionContract = { empty: [] };

export const topicsOwnerSubject = (repositories: {
  readonly householdsRepository: HouseholdsRepository;
  readonly topicsRepository: TopicsRepository;
}): HouseholdDataOwnerSubject => {
  const { householdsRepository, topicsRepository } = repositories;
  const topics = makeTopics({
    householdsRepository,
    topicsRepository,
    meetingsRepository: makeFakeMeetingsRepository(),
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-20T09:30:00.000Z")),
  });

  const stored = async (household: Household): Promise<Identity> => {
    const identity = household.members.find((member) => member.identity)?.identity;
    if (!identity) throw new Error("A Household needs a linked Member to add Topics");
    if (!(await householdsRepository.findByIdentity(identity))) {
      const created = await householdsRepository.create(household);
      if (!created.ok) throw new Error(created.error);
    }
    return identity;
  };

  const add = async (identity: Identity, text: string, isPrivate: boolean) => {
    const added = await topics.addTopicFor(identity, { text, private: isPrivate });
    if (!added.ok) throw new Error(added.error);
  };

  return {
    owner: topics.householdData,
    keepDataFor: async (household) => {
      await add(await stored(household), "Plan a weekend away", false);
    },
    privateEntries: "kept",
    keepPrivateDataFor: async (household, author) => {
      await stored(household);
      await add(author.identity, "Birthday surprise", true);
    },
    holdsDataFor: async (household) =>
      (await topicsRepository.topicsOf(household.id)).length > 0,
  };
};
