import { HouseholdId, MemberId, TopicId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import type { Topic } from "./core";
import type { TopicsRepository } from "./ports";

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: { provider: "apple", subject: "apple-alex" } },
    { id: samId, name: "Sam" },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: jordanId, name: "Jordan", identity: { provider: "apple", subject: "apple-jordan" } },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const addedAt = new Date("2026-11-18T19:00:00.000Z");

const weekendAway: Topic = {
  id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  author: alexId,
  text: "Plan a weekend away",
  private: false,
  position: 0,
  addedAt,
};

const samsSurprise: Topic = {
  id: TopicId.parse("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"),
  author: samId,
  text: "Alex's birthday surprise",
  private: true,
  position: 1,
  addedAt,
};

const jordansTopic: Topic = {
  id: TopicId.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"),
  author: jordanId,
  text: "Holiday plans",
  private: false,
  position: 0,
  addedAt,
};

const byPosition = (topics: readonly Topic[]) =>
  [...topics].sort((a, b) => a.position - b.position);

// The single description of how any TopicsRepository behaves. Runs against
// the in-memory fake (fast suite) and the Postgres adapter (integration
// suite). The suite hands over the Households its Topics belong to, which a
// database adapter stores first.
export const describeTopicsRepository = (
  name: string,
  makeRepository: (households: readonly Household[]) => Promise<TopicsRepository>,
) => {
  describe(`TopicsRepository: ${name}`, () => {
    const withTopics = async (...topics: readonly (readonly [Household, Topic])[]) => {
      const repository = await makeRepository([alexAndSam, jordanAndRiley]);
      for (const [household, topic] of topics) await repository.add(household.id, topic);
      return repository;
    };

    it("has no Topics for a Household that hasn't added any", async () => {
      const repository = await withTopics();

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("keeps each Household's Topics, Private Topics included, apart from other Households'", async () => {
      const repository = await withTopics(
        [alexAndSam, weekendAway],
        [alexAndSam, samsSurprise],
        [jordanAndRiley, jordansTopic],
      );

      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([
        weekendAway,
        samsSurprise,
      ]);
      expect(await repository.topicsOf(jordanAndRiley.id)).toEqual([jordansTopic]);
    });

    it("writes only the values named", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      await repository.update(alexAndSam.id, { id: weekendAway.id, text: "Weekend in Asheville" });
      await repository.update(alexAndSam.id, { id: samsSurprise.id, private: false });

      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([
        { ...weekendAway, text: "Weekend in Asheville" },
        { ...samsSurprise, private: false },
      ]);
    });

    it("moves Topics to the positions given", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      await repository.setPositions(alexAndSam.id, [
        { id: samsSurprise.id, position: 0 },
        { id: weekendAway.id, position: 1 },
      ]);

      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([
        { ...samsSurprise, position: 0 },
        { ...weekendAway, position: 1 },
      ]);
    });

    it("removes a Topic, and removing it again does nothing", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      await repository.remove(alexAndSam.id, weekendAway.id);
      await repository.remove(alexAndSam.id, weekendAway.id);

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("never reaches another Household's Topic", async () => {
      const repository = await withTopics([jordanAndRiley, jordansTopic]);

      await repository.update(alexAndSam.id, { id: jordansTopic.id, text: "Changed" });
      await repository.setPositions(alexAndSam.id, [{ id: jordansTopic.id, position: 5 }]);
      await repository.remove(alexAndSam.id, jordansTopic.id);

      expect(await repository.topicsOf(jordanAndRiley.id)).toEqual([jordansTopic]);
    });

    it("deletes every Topic of a Household, leaving other Households' alone, and again without complaint", async () => {
      const repository = await withTopics(
        [alexAndSam, weekendAway],
        [alexAndSam, samsSurprise],
        [jordanAndRiley, jordansTopic],
      );

      await repository.deleteHouseholdTopics(alexAndSam.id);
      await repository.deleteHouseholdTopics(alexAndSam.id);

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
      expect(await repository.topicsOf(jordanAndRiley.id)).toEqual([jordansTopic]);
    });
  });
};
