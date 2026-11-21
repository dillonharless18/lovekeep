import { HouseholdId, MAX_OPEN_TOPICS, MemberId, TopicId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import type { Topic } from "./core";
import type { TopicsRepository } from "./ports";

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");

export const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: { provider: "apple", subject: "apple-alex" } },
    { id: samId, name: "Sam" },
  ],
};

export const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: jordanId, name: "Jordan", identity: { provider: "apple", subject: "apple-jordan" } },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const alex = { member: alexId, meetingStartedAt: undefined };
const sam = { member: samId, meetingStartedAt: undefined };
const jordan = { member: jordanId, meetingStartedAt: undefined };

const addedAt = new Date("2026-11-18T19:00:00.000Z");
const alexInMeeting = { ...alex, meetingStartedAt: new Date("2026-11-20T09:30:00.000Z") };
const alexInEarlierMeeting = { ...alex, meetingStartedAt: new Date("2026-11-18T18:00:00.000Z") };
const alexAtTheStart = { ...alex, meetingStartedAt: addedAt };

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

const topicNumbered = (n: number, author = alexId): Topic => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  author,
  text: `Topic ${n}`,
  private: false,
  position: n,
  addedAt,
});

const byPosition = (topics: readonly Topic[]) =>
  [...topics].sort((a, b) => a.position - b.position);

export const describeTopicsRepository = (
  name: string,
  makeRepository: (households: readonly Household[]) => Promise<TopicsRepository>,
) => {
  describe(`TopicsRepository: ${name}`, () => {
    const withTopics = async (...topics: readonly (readonly [Household, Topic])[]) => {
      const repository = await makeRepository([alexAndSam, jordanAndRiley]);
      for (const [household, topic] of topics) {
        const added = await repository.add(household.id, { topic, inboxHoldsAtMost: MAX_OPEN_TOPICS });
        if (!added.ok) throw new Error(added.error);
      }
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

    it("writes only the values named, reporting each write as matched", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alex, { id: weekendAway.id, text: "Weekend in Asheville" }),
      ).toBe("matched");
      expect(
        await repository.update(alexAndSam.id, sam, { id: samsSurprise.id, private: false }),
      ).toBe("matched");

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

    it("removes a Topic, and reports removing it again as missed", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      expect(await repository.remove(alexAndSam.id, sam, weekendAway.id)).toBe("matched");
      expect(await repository.remove(alexAndSam.id, sam, weekendAway.id)).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("never reaches another Household's Topic", async () => {
      const repository = await withTopics([jordanAndRiley, jordansTopic]);

      expect(
        await repository.update(alexAndSam.id, jordan, { id: jordansTopic.id, text: "Changed" }),
      ).toBe("missed");
      await repository.setPositions(alexAndSam.id, [{ id: jordansTopic.id, position: 5 }]);
      expect(await repository.remove(alexAndSam.id, jordan, jordansTopic.id)).toBe("missed");

      expect(await repository.topicsOf(jordanAndRiley.id)).toEqual([jordansTopic]);
    });

    it("never writes to or removes another Member's Private Topic", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alex, { id: samsSurprise.id, text: "Found it" }),
      ).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alex, samsSurprise.id)).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("writes to and removes another Member's Private Topic added before the Meeting started", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise], [alexAndSam, weekendAway]);

      expect(
        await repository.update(alexAndSam.id, alexInMeeting, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexInMeeting, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([weekendAway]);
    });

    it("writes to and removes another Member's Private Topic added at the instant the Meeting started", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexAtTheStart, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAtTheStart, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("never writes to or removes another Member's Private Topic added after the Meeting started", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexInEarlierMeeting, { id: samsSurprise.id, text: "Found it" }),
      ).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexInEarlierMeeting, samsSurprise.id)).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("stores a Topic only while the inbox holds fewer than the addition allows", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      const added = await repository.add(alexAndSam.id, {
        topic: topicNumbered(7),
        inboxHoldsAtMost: 2,
      });

      expect(added).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await repository.topicsOf(alexAndSam.id)).toHaveLength(2);
    });

    it("counts only the Household's own Topics toward its limit", async () => {
      const repository = await withTopics([jordanAndRiley, jordansTopic]);

      expect(
        await repository.add(alexAndSam.id, { topic: weekendAway, inboxHoldsAtMost: 1 }),
      ).toEqual({ ok: true, value: undefined });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await withTopics([alexAndSam, weekendAway]);

      const racing = await Promise.all(
        [7, 8, 9, 10].map((n) =>
          repository.add(alexAndSam.id, { topic: topicNumbered(n), inboxHoldsAtMost: 2 }),
        ),
      );

      expect(racing.filter(({ ok }) => ok)).toHaveLength(1);
      expect(await repository.topicsOf(alexAndSam.id)).toHaveLength(2);
    });

    it("reports a write to a Topic that's gone as missed", async () => {
      const repository = await withTopics([alexAndSam, weekendAway]);
      await repository.remove(alexAndSam.id, alex, weekendAway.id);

      expect(
        await repository.update(alexAndSam.id, alex, { id: weekendAway.id, text: "Back again" }),
      ).toBe("missed");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("reports a write that names no values as matched", async () => {
      const repository = await withTopics([alexAndSam, weekendAway]);

      expect(await repository.update(alexAndSam.id, alex, { id: weekendAway.id })).toBe("matched");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([weekendAway]);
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
