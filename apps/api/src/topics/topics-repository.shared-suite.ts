import { TopicId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { alexAndSam, alexId, jordanAndRiley, jordanId, samId } from "../testing/households";
import { TOPIC_LIMITS, topicViewer, type Topic, type TopicViewer } from "./core";
import type { TopicsRepository } from "./ports";

const alex = topicViewer(alexId, undefined);
const sam = topicViewer(samId, undefined);
const jordan = topicViewer(jordanId, undefined);

const addedAt = new Date("2026-11-18T19:00:00.000Z");
const alexAfterConsent = { ...alex, revealedUpTo: new Date("2026-11-20T09:30:00.000Z") };
const alexAfterEarlierConsent = { ...alex, revealedUpTo: new Date("2026-11-18T18:00:00.000Z") };
const alexAsConsentIsGiven = { ...alex, revealedUpTo: addedAt };

const madePrivateAt = new Date("2026-11-20T10:15:00.000Z");
const alexAfterNextConsent = { ...alex, revealedUpTo: new Date("2026-11-27T09:30:00.000Z") };

const weekendAway: Topic = {
  id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  author: alexId,
  typist: alexId,
  text: "Plan a weekend away",
  privateSince: null,
  position: 0,
  addedAt,
};

const samsSurprise: Topic = {
  id: TopicId.parse("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"),
  author: samId,
  typist: samId,
  text: "Alex's birthday surprise",
  privateSince: addedAt,
  position: 1,
  addedAt,
};

const jordansTopic: Topic = {
  id: TopicId.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"),
  author: jordanId,
  typist: jordanId,
  text: "Holiday plans",
  privateSince: null,
  position: 0,
  addedAt,
};

const topicNumbered = (n: number, author = alexId): Topic => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  author,
  typist: author,
  text: `Topic ${n}`,
  privateSince: null,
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
        const added = await repository.add(household.id, topicViewer(topic.author, undefined), { topic, limits: TOPIC_LIMITS });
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

    it("keeps text the Topic text rule would refuse, through reads, edits and removal", async () => {
      const spoofed = { ...weekendAway, text: "Daycare \u202Estsoc" };
      const repository = await withTopics([alexAndSam, spoofed]);

      expect(await repository.update(alexAndSam.id, alex, { id: spoofed.id, privateSince: madePrivateAt })).toBe("matched");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([{ ...spoofed, privateSince: madePrivateAt }]);
      expect(await repository.remove(alexAndSam.id, alex, spoofed.id)).toBe("matched");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("keeps who typed a Topic apart from its author, through another Member's edit, and says when that isn't known", async () => {
      const typedByAlex = { ...topicNumbered(1, samId), typist: alexId };
      const typistNotKnown = { ...topicNumbered(2), typist: null };
      const repository = await withTopics([alexAndSam, typedByAlex], [alexAndSam, typistNotKnown]);

      await repository.update(alexAndSam.id, sam, { id: typedByAlex.id, text: "Swim lessons" });

      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([
        { ...typedByAlex, text: "Swim lessons" },
        typistNotKnown,
      ]);
    });

    it("writes only the values named, reporting each write as matched", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alex, { id: weekendAway.id, text: "Weekend in Asheville" }),
      ).toBe("matched");
      expect(
        await repository.update(alexAndSam.id, sam, { id: samsSurprise.id, privateSince: null }),
      ).toBe("matched");

      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([
        { ...weekendAway, text: "Weekend in Asheville" },
        { ...samsSurprise, privateSince: null },
      ]);
    });

    it("moves Topics to the positions given", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      const moved = await repository.setPositions(alexAndSam.id, alex, {
        order: [weekendAway.id],
        positions: [
          { id: samsSurprise.id, position: 0 },
          { id: weekendAway.id, position: 1 },
        ],
      });

      expect(moved).toBe("matched");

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
      expect(
        await repository.setPositions(alexAndSam.id, jordan, {
          order: [jordansTopic.id],
          positions: [{ id: jordansTopic.id, position: 5 }],
        }),
      ).toBe("missed");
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

    it("writes to and removes another Member's Private Topic added before Consent", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise], [alexAndSam, weekendAway]);

      expect(
        await repository.update(alexAndSam.id, alexAfterConsent, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAfterConsent, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([weekendAway]);
    });

    it("writes to and removes another Member's Private Topic added at the instant Consent was given", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexAsConsentIsGiven, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAsConsentIsGiven, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("never writes to or removes another Member's Private Topic added after Consent", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexAfterEarlierConsent, { id: samsSurprise.id, text: "Found it" }),
      ).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexAfterEarlierConsent, samsSurprise.id)).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("never writes to or removes a Topic its author made private after Consent, until the next Consent", async () => {
      const samsDaycare = { ...weekendAway, author: samId };
      const repository = await withTopics([alexAndSam, samsDaycare]);
      await repository.update(alexAndSam.id, sam, { id: samsDaycare.id, privateSince: madePrivateAt });

      expect(await repository.update(alexAndSam.id, alexAfterConsent, { id: samsDaycare.id, text: "Found it" })).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexAfterConsent, samsDaycare.id)).toBe("missed");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([{ ...samsDaycare, privateSince: madePrivateAt }]);

      expect(await repository.update(alexAndSam.id, alexAfterNextConsent, { id: samsDaycare.id, text: "Daycare" })).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAfterNextConsent, samsDaycare.id)).toBe("matched");
    });

    it("moves nothing when the order names a Topic its author has since made private, or one that's gone", async () => {
      const samsDaycare = { ...topicNumbered(1, samId), privateSince: madePrivateAt };
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsDaycare]);
      const swap = (viewer: TopicViewer) =>
        repository.setPositions(alexAndSam.id, viewer, {
          order: [samsDaycare.id, weekendAway.id],
          positions: [
            { id: samsDaycare.id, position: 0 },
            { id: weekendAway.id, position: 1 },
          ],
        });

      expect(await swap(alexAfterConsent)).toBe("missed");
      expect(byPosition(await repository.topicsOf(alexAndSam.id))).toEqual([weekendAway, samsDaycare]);

      await repository.remove(alexAndSam.id, sam, samsDaycare.id);
      expect(await swap(sam)).toBe("missed");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([weekendAway]);
    });

    it("keeps since when a Private Topic is private when a late write makes it private again, until it's shared", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);
      const makePrivate = () => repository.update(alexAndSam.id, sam, { id: samsSurprise.id, privateSince: madePrivateAt });

      expect(await makePrivate()).toBe("matched");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);

      await repository.update(alexAndSam.id, sam, { id: samsSurprise.id, privateSince: null });
      await makePrivate();
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([{ ...samsSurprise, privateSince: madePrivateAt }]);
    });

    it("stores a Topic only while the inbox holds fewer than the addition allows", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, topicNumbered(1, samId)]);

      const added = await repository.add(alexAndSam.id, alex, {
        topic: topicNumbered(7),
        limits: { ...TOPIC_LIMITS, inboxHoldsAtMost: 2 },
      });

      expect(added).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await repository.topicsOf(alexAndSam.id)).toHaveLength(2);
    });

    it("counts another Member's Private Topic toward the limit only once it's revealed to whoever is adding", async () => {
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);
      const addOneMore = (viewer: TopicViewer) =>
        repository.add(alexAndSam.id, viewer, { topic: topicNumbered(7), limits: { ...TOPIC_LIMITS, inboxHoldsAtMost: 2 } });

      expect(await addOneMore(alexAfterConsent)).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await addOneMore(sam)).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await addOneMore(alexAfterEarlierConsent)).toEqual({ ok: true, value: undefined });
    });

    it("counts Topics hidden from whoever is adding toward what the Household can hold", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);
      const addWhileHouseholdHoldsAtMost = (householdHoldsAtMost: number) =>
        repository.add(alexAndSam.id, alex, { topic: topicNumbered(7), limits: { ...TOPIC_LIMITS, householdHoldsAtMost } });

      expect(await addWhileHouseholdHoldsAtMost(1)).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await addWhileHouseholdHoldsAtMost(2)).toEqual({ ok: true, value: undefined });
    });

    it("lets only one of two Members racing for the Household's last place land", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);
      const limits = { ...TOPIC_LIMITS, householdHoldsAtMost: 2 };

      const racing = await Promise.all([
        repository.add(alexAndSam.id, alex, { topic: topicNumbered(7), limits }),
        repository.add(alexAndSam.id, sam, { topic: topicNumbered(8, samId), limits }),
      ]);

      expect(racing.filter(({ ok }) => ok)).toHaveLength(1);
      expect(await repository.topicsOf(alexAndSam.id)).toHaveLength(2);
    });

    it("counts only the Household's own Topics toward its limit", async () => {
      const repository = await withTopics([jordanAndRiley, jordansTopic]);

      expect(
        await repository.add(alexAndSam.id, alex, { topic: weekendAway, limits: { inboxHoldsAtMost: 1, householdHoldsAtMost: 1 } }),
      ).toEqual({ ok: true, value: undefined });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await withTopics([alexAndSam, weekendAway]);

      const racing = await Promise.all(
        [7, 8, 9, 10].map((n) =>
          repository.add(alexAndSam.id, alex, { topic: topicNumbered(n), limits: { ...TOPIC_LIMITS, inboxHoldsAtMost: 2 } }),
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
