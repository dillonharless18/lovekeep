import { MAX_OPEN_TOPICS, TopicId, type MemberId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { memberWithId, type Household } from "../households/core";
import { alexAndSamLinked as alexAndSam, alexId, alexIdentity, jordanAndRiley, jordanId, jordanIdentity, rileyId, samId, samIdentity } from "../testing/households";
import type { Topic, TopicViewer } from "./core";
import type { TopicsRepository } from "./ports";
import { revealedAt } from "../testing/meetings";

const alex = { member: alexId, identity: alexIdentity, reveals: [] };
const sam = { member: samId, identity: samIdentity, reveals: [] };
const jordan = { member: jordanId, identity: jordanIdentity, reveals: [] };

const addedAt = new Date("2026-11-18T19:00:00.000Z");
const alexAfterBothRevealed = { ...alex, reveals: revealedAt(new Date("2026-11-20T09:30:00.000Z")) };
const alexAfterEarlierReveals = { ...alex, reveals: revealedAt(new Date("2026-11-18T18:00:00.000Z")) };
const alexAsBothReveal = { ...alex, reveals: revealedAt(addedAt) };

const madePrivateAt = new Date("2026-11-20T10:15:00.000Z");
const alexAfterNextReveals = { ...alex, reveals: revealedAt(new Date("2026-11-27T09:30:00.000Z")) };

const weekendAway: Topic = {
  id: TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9"),
  author: alexId,
  text: "Plan a weekend away",
  privateSince: null,
  position: 0,
  addedAt,
};

const samsSurprise: Topic = {
  id: TopicId.parse("2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d"),
  author: samId,
  text: "Alex's birthday surprise",
  privateSince: addedAt,
  position: 1,
  addedAt,
};

const jordansTopic: Topic = {
  id: TopicId.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"),
  author: jordanId,
  text: "Holiday plans",
  privateSince: null,
  position: 0,
  addedAt,
};

const topicNumbered = (n: number, author = alexId): Topic => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  author,
  text: `Topic ${n}`,
  privateSince: null,
  position: n,
  addedAt,
});

const linkOf = (household: Household, author: MemberId) => memberWithId(household, author)?.identity ?? alexIdentity;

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
        const added = await repository.add(household.id, { topic, addedBy: linkOf(household, topic.author), inboxHoldsAtMost: MAX_OPEN_TOPICS });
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

    it("writes to and removes another Member's Private Topic added before its author's Reveal", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise], [alexAndSam, weekendAway]);

      expect(
        await repository.update(alexAndSam.id, alexAfterBothRevealed, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAfterBothRevealed, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([weekendAway]);
    });

    it("writes to and removes another Member's Private Topic added at the instant of its author's Reveal", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexAsBothReveal, { id: samsSurprise.id, text: "Party on Saturday" }),
      ).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAsBothReveal, samsSurprise.id)).toBe("matched");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([]);
    });

    it("never writes to or removes another Member's Private Topic added after its author's Reveal", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);

      expect(
        await repository.update(alexAndSam.id, alexAfterEarlierReveals, { id: samsSurprise.id, text: "Found it" }),
      ).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexAfterEarlierReveals, samsSurprise.id)).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsSurprise]);
    });

    it("never writes to or removes a Topic its author made private after their Reveal, until their next", async () => {
      const samsDaycare = { ...weekendAway, author: samId };
      const repository = await withTopics([alexAndSam, samsDaycare]);
      await repository.update(alexAndSam.id, sam, { id: samsDaycare.id, privateSince: madePrivateAt });

      expect(await repository.update(alexAndSam.id, alexAfterBothRevealed, { id: samsDaycare.id, text: "Found it" })).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexAfterBothRevealed, samsDaycare.id)).toBe("missed");
      expect(await repository.topicsOf(alexAndSam.id)).toEqual([{ ...samsDaycare, privateSince: madePrivateAt }]);

      expect(await repository.update(alexAndSam.id, alexAfterNextReveals, { id: samsDaycare.id, text: "Daycare" })).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAfterNextReveals, samsDaycare.id)).toBe("matched");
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

      expect(await swap(alexAfterBothRevealed)).toBe("missed");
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
      const repository = await withTopics([alexAndSam, weekendAway], [alexAndSam, samsSurprise]);

      const added = await repository.add(alexAndSam.id, {
        topic: topicNumbered(7),
        addedBy: alexIdentity,
        inboxHoldsAtMost: 2,
      });

      expect(added).toEqual({ ok: false, error: "topic-inbox-full" });
      expect(await repository.topicsOf(alexAndSam.id)).toHaveLength(2);
    });

    it("counts only the Household's own Topics toward its limit", async () => {
      const repository = await withTopics([jordanAndRiley, jordansTopic]);

      expect(
        await repository.add(alexAndSam.id, { topic: weekendAway, addedBy: alexIdentity, inboxHoldsAtMost: 1 }),
      ).toEqual({ ok: true, value: undefined });
    });

    it("lets only one of several adds racing for the last place land", async () => {
      const repository = await withTopics([alexAndSam, weekendAway]);

      const racing = await Promise.all(
        [7, 8, 9, 10].map((n) =>
          repository.add(alexAndSam.id, { topic: topicNumbered(n), addedBy: alexIdentity, inboxHoldsAtMost: 2 }),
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

    it("stores nothing private to a Member who isn't linked, but keeps a shared Topic of theirs", async () => {
      const rileys = topicNumbered(1, rileyId);
      const repository = await withTopics([jordanAndRiley, rileys]);
      const riley = { member: rileyId, identity: jordanIdentity, reveals: [] };

      expect(
        await repository.add(jordanAndRiley.id, {
          topic: { ...topicNumbered(2, rileyId), privateSince: addedAt },
          addedBy: jordanIdentity,
          inboxHoldsAtMost: MAX_OPEN_TOPICS,
        }),
      ).toEqual({ ok: false, error: "member-link-changed" });
      expect(await repository.update(jordanAndRiley.id, riley, { id: rileys.id, privateSince: madePrivateAt })).toBe("missed");

      expect(await repository.topicsOf(jordanAndRiley.id)).toEqual([rileys]);
    });

    it("stores nothing private for someone whose link to the author's Member has since passed to someone else", async () => {
      const samsShared = topicNumbered(1, samId);
      const repository = await withTopics([alexAndSam, samsShared]);
      const samBefore = { ...sam, identity: jordanIdentity };

      expect(
        await repository.add(alexAndSam.id, { topic: samsSurprise, addedBy: samBefore.identity, inboxHoldsAtMost: MAX_OPEN_TOPICS }),
      ).toEqual({ ok: false, error: "member-link-changed" });
      expect(await repository.update(alexAndSam.id, samBefore, { id: samsShared.id, privateSince: madePrivateAt })).toBe("missed");

      expect(await repository.topicsOf(alexAndSam.id)).toEqual([samsShared]);
    });

    it("removes a Member's Private Topics their own Reveals haven't shown, keeping every Topic the others can see", async () => {
      const alexsSurprise = { ...topicNumbered(1), privateSince: addedAt };
      const samsRevealed = { ...topicNumbered(2, samId), privateSince: addedAt };
      const samsNewer = { ...topicNumbered(3, samId), privateSince: madePrivateAt };
      const samsShared = topicNumbered(4, samId);
      const jordansSurprise = { ...jordansTopic, privateSince: madePrivateAt };
      const topics = [
        [alexAndSam, alexsSurprise],
        [alexAndSam, samsRevealed],
        [alexAndSam, samsNewer],
        [alexAndSam, samsShared],
        [jordanAndRiley, jordansSurprise],
      ] as const;

      const sinceTheirReveal = await withTopics(...topics);
      await sinceTheirReveal.removeUnrevealedOf(alexAndSam.id, { ...sam, reveals: revealedAt(addedAt) });
      expect(byPosition(await sinceTheirReveal.topicsOf(alexAndSam.id))).toEqual([alexsSurprise, samsRevealed, samsShared]);

      const afterAlexsRevealOnly = await withTopics(...topics);
      await afterAlexsRevealOnly.removeUnrevealedOf(alexAndSam.id, { ...sam, reveals: [{ memberId: alexId, givenAt: madePrivateAt }] });
      expect(byPosition(await afterAlexsRevealOnly.topicsOf(alexAndSam.id))).toEqual([alexsSurprise, samsShared]);

      const beforeAnyReveal = await withTopics(...topics);
      await beforeAnyReveal.removeUnrevealedOf(alexAndSam.id, sam);
      expect(byPosition(await beforeAnyReveal.topicsOf(alexAndSam.id))).toEqual([alexsSurprise, samsShared]);
      expect(await beforeAnyReveal.topicsOf(jordanAndRiley.id)).toEqual([jordansSurprise]);
    });

    it("lets a Member write to another's Private Topic only past that author's own Reveal, not another Member's", async () => {
      const repository = await withTopics([alexAndSam, samsSurprise]);
      const alexAfterOwnReveal = { ...alex, reveals: [{ memberId: alexId, givenAt: madePrivateAt }] };
      const alexAfterSamsReveal = { ...alex, reveals: [{ memberId: samId, givenAt: madePrivateAt }] };

      expect(await repository.update(alexAndSam.id, alexAfterOwnReveal, { id: samsSurprise.id, text: "Found it" })).toBe("missed");
      expect(await repository.remove(alexAndSam.id, alexAfterOwnReveal, samsSurprise.id)).toBe("missed");
      expect(await repository.update(alexAndSam.id, alexAfterSamsReveal, { id: samsSurprise.id, text: "Found it" })).toBe("matched");
      expect(await repository.remove(alexAndSam.id, alexAfterSamsReveal, samsSurprise.id)).toBe("matched");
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
