import { HouseholdId, MemberId, TopicId, type MeetingId, type TopicView } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeEntitlementProvider } from "../entitlements/fake-entitlement-provider";
import { storeFailed, storeUploaded } from "../testing/meetings";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeMeetings } from "../meetings/shell";
import { alexAndSam as alexAndUnlinkedSam, jordanAndRiley, jordanId, jordanIdentity as jordan } from "../testing/households";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeFakeTopicsRepository } from "./fake-topics-repository";
import type { TopicsRepository } from "./ports";
import { makeTopics, type Topics } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const stranger = { provider: "apple", subject: "apple-stranger" } as const;

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: alexId, name: "Alex", identity: alex },
    { id: samId, name: "Sam", identity: sam },
  ],
};

const now = new Date("2026-11-20T09:30:00.000Z");
const atConsent = new Date("2026-11-20T09:40:00.000Z");
const afterConsent = new Date("2026-11-20T10:15:00.000Z");
const atNextConsent = new Date("2026-11-27T09:40:00.000Z");

const makeTestTopics = () => {
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const storedTopics = makeFakeTopicsRepository({ householdsRepository });
  const landingAfterTheLoad: (() => Promise<unknown>)[] = [];
  const topicsRepository: TopicsRepository = {
    ...storedTopics,
    topicsOf: async (householdId) => {
      const loaded = await storedTopics.topicsOf(householdId);
      await landingAfterTheLoad.pop()?.();
      return loaded;
    },
  };
  const meetingsRepository = makeFakeMeetingsRepository();
  const idGenerator = makeFakeIdGenerator();
  const clock = makeFakeClock(now);
  const topics = makeTopics({ householdsRepository, topicsRepository, meetingsRepository, idGenerator, clock });
  const meetings = makeMeetings({ householdsRepository, meetingsRepository, audioStore: makeFakeAudioStore(clock), workQueue: makeIdleWorkQueue(), entitlementProvider: makeFakeEntitlementProvider(), idGenerator, clock });

  const add = async (identity: typeof alex | typeof sam | typeof jordan, text: string, isPrivate = false) => {
    const added = await topics.addTopicFor(identity, { text, private: isPrivate });
    if (!added.ok) throw new Error(added.error);
    return added.value;
  };

  const textsFor = async (identity: typeof alex | typeof sam | typeof jordan) => {
    const listed = await topics.listTopicsFor(identity);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.topics.map(({ text }) => text);
  };

  const start = async (identity: typeof alex | typeof sam) => {
    const started = await meetings.startUnscheduledMeetingFor(identity);
    if (!started.ok) throw new Error(started.error);
    return started.value.meeting.id;
  };

  const startWithConsent = async (identity: typeof alex | typeof sam) => {
    const meetingId = await start(identity);
    const consented = await meetings.recordConsentFor(identity, meetingId);
    if (!consented.ok) throw new Error(consented.error);
    return meetingId;
  };

  const reveal = async (identity: typeof alex | typeof sam, meetingId: MeetingId) => {
    const revealed = await meetings.revealPrivateTopicsFor(identity, meetingId);
    if (!revealed.ok) throw new Error(revealed.error);
  };

  return { topics, meetings, meetingsRepository, topicsRepository, householdsRepository, clock, add, textsFor, start, startWithConsent, reveal, landingAfterTheLoad };
};

describe("Topics", () => {
  it("adds Topics to the end of the Household's inbox, which every Member shares", async () => {
    const { topics, add, textsFor } = makeTestTopics();

    const added = await topics.addTopicFor(alex, { text: "Plan a weekend away", private: false });
    await add(sam, "Daycare costs");

    expect(added).toEqual({
      ok: true,
      value: { id: expect.any(String), text: "Plan a weekend away", private: false, author: alexId },
    });
    expect(await textsFor(alex)).toEqual(["Plan a weekend away", "Daycare costs"]);
    expect(await textsFor(sam)).toEqual(["Plan a weekend away", "Daycare costs"]);
    expect(await textsFor(jordan)).toEqual([]);
  });

  it("keeps a Topic added for a Member theirs once they sign in on their own phone", async () => {
    const householdsRepository = makeFakeHouseholdsRepository([alexAndUnlinkedSam]);
    const topics = makeTopics({
      householdsRepository,
      topicsRepository: makeFakeTopicsRepository({ householdsRepository }),
      meetingsRepository: makeFakeMeetingsRepository(),
      idGenerator: makeFakeIdGenerator(),
      clock: makeFakeClock(now),
    });
    const added = await topics.addTopicFor(alex, {
      text: "Daycare costs",
      private: false,
      author: samId,
    });
    if (!added.ok) throw new Error(added.error);

    householdsRepository.linkIdentity(alexAndSam.id, samId, sam);
    const markedBySam = await topics.editTopicFor(sam, added.value.id, { private: true });

    expect(markedBySam).toEqual({
      ok: true,
      value: { id: added.value.id, text: "Daycare costs", private: true, author: samId },
    });
  });

  it("stores nothing for a Topic from another Household's Member, or a private one from the other Member", async () => {
    const { topics, topicsRepository } = makeTestTopics();

    expect(await topics.addTopicFor(alex, { text: "Hello", private: false, author: jordanId })).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
    expect(await topics.addTopicFor(alex, { text: "Hello", private: true, author: samId })).toEqual({
      ok: false,
      error: "not-topic-author",
    });
    expect(await topicsRepository.topicsOf(alexAndSam.id)).toEqual([]);
    expect(await topicsRepository.topicsOf(jordanAndRiley.id)).toEqual([]);
  });

  it("shows a Private Topic only to its author", async () => {
    const { add, textsFor } = makeTestTopics();
    await add(alex, "Plan a weekend away");
    await add(sam, "Alex's birthday surprise", true);

    expect(await textsFor(sam)).toEqual(["Plan a weekend away", "Alex's birthday surprise"]);
    expect(await textsFor(alex)).toEqual(["Plan a weekend away"]);
  });

  it("reveals no Private Topic to a Member who starts a Meeting alone", async () => {
    const { topics, add, textsFor, start } = makeTestTopics();
    const surprise = await add(sam, "Alex's birthday surprise", true);

    await start(alex);

    expect(await textsFor(alex)).toEqual([]);
    expect(await topics.editTopicFor(alex, surprise.id, { text: "Found it" })).toEqual({ ok: false, error: "topic-not-found" });
    expect(await topics.removeTopicFor(alex, surprise.id)).toEqual({ ok: false, error: "topic-not-found" });
    expect(await textsFor(sam)).toEqual(["Alex's birthday surprise"]);
  });

  it("reveals with Consent only the Recording Member's own Private Topics, and keeps the other Member's hidden once the Meeting ends", async () => {
    const { meetings, clock, add, textsFor, startWithConsent } = makeTestTopics();
    await add(alex, "Feeling stretched at work", true);
    await add(sam, "Alex's birthday surprise", true);

    const meetingId = await startWithConsent(alex);
    clock.set(afterConsent);
    await meetings.endMeetingFor(alex, meetingId);

    expect(await textsFor(alex)).toEqual(["Feeling stretched at work"]);
    expect(await textsFor(sam)).toEqual(["Feeling stretched at work", "Alex's birthday surprise"]);
  });

  it("keeps the other Member's Private Topics hidden when the Recording Member reveals again after Consent", async () => {
    const { clock, add, textsFor, startWithConsent, reveal } = makeTestTopics();
    await add(sam, "Alex's birthday surprise", true);
    const meetingId = await startWithConsent(alex);
    clock.set(atConsent);

    await reveal(alex, meetingId);

    expect(await textsFor(alex)).toEqual([]);
    expect(await textsFor(sam)).toEqual(["Alex's birthday surprise"]);
  });

  it("shows the other Member's Private Topics once they reveal them from their own phone, only those made private by then", async () => {
    const { meetings, clock, add, textsFor, startWithConsent, reveal } = makeTestTopics();
    await add(sam, "Alex's birthday surprise", true);
    const meetingId = await startWithConsent(alex);
    clock.set(atConsent);

    await reveal(sam, meetingId);
    clock.set(afterConsent);
    await add(sam, "Anniversary trip", true);

    expect(await textsFor(alex)).toEqual(["Alex's birthday surprise"]);
    await meetings.endMeetingFor(alex, meetingId);
    expect(await textsFor(alex)).toEqual(["Alex's birthday surprise"]);
    expect(await meetings.revealPrivateTopicsFor(sam, meetingId)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    expect(await textsFor(alex)).toEqual(["Alex's birthday surprise"]);
  });

  it("shows the Private Topics of someone who joins in a leaver's place mid-Meeting once they reveal them, though the leaver had revealed", async () => {
    const { topics, meetings, householdsRepository, clock, textsFor, startWithConsent, reveal } = makeTestTopics();
    const meetingId = await startWithConsent(alex);
    await reveal(sam, meetingId);
    householdsRepository.unlinkKeepingOnlyName(alexAndSam.id, samId);
    householdsRepository.linkIdentity(alexAndSam.id, samId, stranger);
    clock.set(afterConsent);
    await topics.addTopicFor(stranger, { text: "Daycare costs", private: true });

    expect(await textsFor(alex)).toEqual([]);
    expect(await meetings.revealPrivateTopicsFor(stranger, meetingId)).toEqual({ ok: true, value: undefined });
    expect(await textsFor(alex)).toEqual(["Daycare costs"]);
  });

  it("keeps hidden a Private Topic added after its author's Reveal, which belongs to the next Meeting", async () => {
    const { clock, add, textsFor, startWithConsent } = makeTestTopics();
    await startWithConsent(alex);
    clock.set(afterConsent);

    await add(sam, "Alex's birthday surprise", true);

    expect(await textsFor(alex)).toEqual([]);
    expect(await textsFor(sam)).toEqual(["Alex's birthday surprise"]);
  });

  it("keeps a Private Topic revealed once its Meeting is over and another starts, and a newer one hidden", async () => {
    const { meetingsRepository, clock, add, textsFor, start, startWithConsent } = makeTestTopics();
    await add(sam, "Alex's birthday surprise", true);
    const meetingId = await startWithConsent(sam);
    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: meetingId });
    clock.set(afterConsent);

    await add(sam, "Anniversary trip", true);
    await start(alex);

    expect(await textsFor(alex)).toEqual(["Alex's birthday surprise"]);
    expect(await textsFor(sam)).toEqual(["Alex's birthday surprise", "Anniversary trip"]);
  });

  it("keeps a Private Topic revealed once the Meeting that revealed it has failed", async () => {
    const { meetingsRepository, add, textsFor, startWithConsent } = makeTestTopics();
    await add(sam, "Alex's birthday surprise", true);
    const meetingId = await startWithConsent(sam);

    expect((await storeFailed(meetingsRepository, { householdId: alexAndSam.id, id: meetingId })).ok).toBe(true);

    expect(await textsFor(alex)).toEqual(["Alex's birthday surprise"]);
  });

  it("lets the other Member edit and remove a Private Topic once its author has revealed it", async () => {
    const { topics, add, textsFor, startWithConsent, reveal } = makeTestTopics();
    const surprise = await add(sam, "Alex's birthday surprise", true);
    const worry = await add(sam, "Feeling stretched at work", true);
    await reveal(sam, await startWithConsent(alex));

    const edited = await topics.editTopicFor(alex, surprise.id, { text: "Party on Saturday" });
    const removed = await topics.removeTopicFor(alex, worry.id);

    expect(edited).toEqual({ ok: true, value: { ...surprise, text: "Party on Saturday" } });
    expect(removed).toEqual({ ok: true, value: undefined });
    expect(await textsFor(sam)).toEqual(["Party on Saturday"]);
  });

  it("hides a Topic from the other Member once its author makes it private after their Reveal, until their next", async () => {
    const { topics, meetingsRepository, clock, add, textsFor, startWithConsent, reveal } = makeTestTopics();
    const weekend = await add(alex, "Plan a weekend away");
    const daycare = await add(sam, "Daycare costs");
    const meetingId = await startWithConsent(alex);
    clock.set(afterConsent);

    await topics.editTopicFor(sam, daycare.id, { private: true });

    const notFound = { ok: false, error: "topic-not-found" };
    expect(await textsFor(alex)).toEqual(["Plan a weekend away"]);
    expect(await topics.editTopicFor(alex, daycare.id, { text: "Found it" })).toEqual(notFound);
    expect(await topics.removeTopicFor(alex, daycare.id)).toEqual(notFound);
    expect(await topics.reorderTopicsFor(alex, [daycare.id, weekend.id])).toEqual({ ok: false, error: "order-out-of-date" });
    expect(await textsFor(sam)).toEqual(["Plan a weekend away", "Daycare costs"]);

    await storeUploaded(meetingsRepository, { householdId: alexAndSam.id, id: meetingId });
    clock.set(atNextConsent);
    const nextMeetingId = await startWithConsent(alex);
    expect(await textsFor(alex)).toEqual(["Plan a weekend away"]);
    await reveal(sam, nextMeetingId);
    expect(await textsFor(alex)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it.each<[string, (topics: Topics, daycare: TopicId, weekend: TopicId) => Promise<unknown>, string]>([
    ["a reorder", (topics, daycare, weekend) => topics.reorderTopicsFor(alex, [daycare, weekend]), "order-out-of-date"],
    ["an edit", (topics, daycare) => topics.editTopicFor(alex, daycare, { text: "Found it" }), "topic-not-found"],
    ["a removal", (topics, daycare) => topics.removeTopicFor(alex, daycare), "topic-not-found"],
  ])("refuses %s when the author makes the Topic private between its load and its save", async (_, act, error) => {
    const { topics, add, textsFor, landingAfterTheLoad } = makeTestTopics();
    const weekend = await add(alex, "Plan a weekend away");
    const daycare = await add(sam, "Daycare costs");
    landingAfterTheLoad.push(() => topics.editTopicFor(sam, daycare.id, { private: true }));

    expect(await act(topics, daycare.id, weekend.id)).toEqual({ ok: false, error });
    expect(await textsFor(sam)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("keeps a revealed Private Topic visible when its author rewords it with the switch as it was, and hides it on a new switch", async () => {
    const { topics, clock, add, textsFor, startWithConsent, reveal } = makeTestTopics();
    const surprise = await add(sam, "Alex's birthday surprise", true);
    await reveal(sam, await startWithConsent(alex));
    clock.set(afterConsent);

    await topics.editTopicFor(sam, surprise.id, { text: "Party on Saturday", private: true });
    expect(await textsFor(alex)).toEqual(["Party on Saturday"]);

    await topics.editTopicFor(sam, surprise.id, { private: false });
    await topics.editTopicFor(sam, surprise.id, { private: true });
    expect(await textsFor(alex)).toEqual([]);
  });

  it("edits a Topic, and lets only its author mark it private", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const daycare = await add(sam, "Daycare costs");

    const edited = await topics.editTopicFor(alex, daycare.id, { text: "Daycare costs next year" });
    const markedByAlex = await topics.editTopicFor(alex, daycare.id, { private: true });
    const markedBySam = await topics.editTopicFor(sam, daycare.id, { private: true });

    expect(edited).toEqual({ ok: true, value: { ...daycare, text: "Daycare costs next year" } });
    expect(markedByAlex).toEqual({ ok: false, error: "not-topic-author" });
    expect(markedBySam.ok && markedBySam.value.private).toBe(true);
    expect(await textsFor(alex)).toEqual([]);
  });

  it("can't edit or remove another Member's Private Topic, which stays as it was", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const surprise = await add(sam, "Alex's birthday surprise", true);

    expect(await topics.editTopicFor(alex, surprise.id, { text: "Found it" })).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(await topics.removeTopicFor(alex, surprise.id)).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(await textsFor(sam)).toEqual(["Alex's birthday surprise"]);
  });

  it("removes a Topic", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const weekend = await add(alex, "Plan a weekend away");
    await add(alex, "Daycare costs");

    expect(await topics.removeTopicFor(sam, weekend.id)).toEqual({ ok: true, value: undefined });
    expect(await textsFor(alex)).toEqual(["Daycare costs"]);
  });

  it("reorders the inbox, keeping another Member's Private Topic where its author put it", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const weekend = await add(alex, "Plan a weekend away");
    await add(sam, "Alex's birthday surprise", true);
    const daycare = await add(alex, "Daycare costs");

    const reordered = await topics.reorderTopicsFor(alex, [daycare.id, weekend.id]);

    expect(reordered.ok && reordered.value.topics.map(({ text }) => text)).toEqual([
      "Daycare costs",
      "Plan a weekend away",
    ]);
    expect(await textsFor(alex)).toEqual(["Daycare costs", "Plan a weekend away"]);
    expect(await textsFor(sam)).toEqual([
      "Daycare costs",
      "Alex's birthday surprise",
      "Plan a weekend away",
    ]);
  });

  it("refuses an order made from an out-of-date inbox, changing nothing", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const weekend = await add(alex, "Plan a weekend away");
    await add(sam, "Daycare costs");

    expect(await topics.reorderTopicsFor(alex, [weekend.id])).toEqual({
      ok: false,
      error: "order-out-of-date",
    });
    expect(await textsFor(alex)).toEqual(["Plan a weekend away", "Daycare costs"]);
  });

  it("never reaches another Household's Topic", async () => {
    const { topics, add, textsFor } = makeTestTopics();
    const jordans = await add(jordan, "Holiday plans");

    expect(await topics.editTopicFor(alex, jordans.id, { text: "Mine now" })).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(await topics.removeTopicFor(alex, jordans.id)).toEqual({
      ok: false,
      error: "topic-not-found",
    });
    expect(await textsFor(jordan)).toEqual(["Holiday plans"]);
  });

  it("does nothing for someone without a Household", async () => {
    const { topics } = makeTestTopics();
    const anyTopic = TopicId.parse("1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9");
    const notSetUp = { ok: false, error: "household-not-set-up" };

    expect(await topics.listTopicsFor(stranger)).toEqual(notSetUp);
    expect(await topics.addTopicFor(stranger, { text: "Hello", private: false })).toEqual(notSetUp);
    expect(await topics.editTopicFor(stranger, anyTopic, { text: "Hello" })).toEqual(notSetUp);
    expect(await topics.removeTopicFor(stranger, anyTopic)).toEqual(notSetUp);
    expect(await topics.reorderTopicsFor(stranger, [])).toEqual(notSetUp);
  });

  describe("as a HouseholdDataOwner", () => {
    it("exports the Topics the asking Member sees, leaving out the other Member's Private Topics", async () => {
      const { topics, add } = makeTestTopics();
      const weekend = await add(alex, "Plan a weekend away");
      const worry = await add(alex, "Feeling stretched at work", true);
      await add(sam, "Alex's birthday surprise", true);

      const section = await topics.householdData.exportHouseholdData?.(alexAndSam, alex);

      const exported = (topic: TopicView) => ({ ...topic, addedAt: now.toISOString() });
      expect(topics.householdData.module).toBe("topics");
      expect(section).toEqual([exported(weekend), exported(worry)]);
    });

    it("leaves out the other Member's Private Topics even once they have revealed them, since the file outlives it", async () => {
      const { topics, add, startWithConsent, reveal } = makeTestTopics();
      const weekend = await add(alex, "Plan a weekend away");
      await add(sam, "Alex's birthday surprise", true);
      await reveal(sam, await startWithConsent(alex));

      const section = await topics.householdData.exportHouseholdData?.(alexAndSam, alex);

      expect(section).toEqual([{ ...weekend, addedAt: now.toISOString() }]);
    });

    it("deletes every Topic of the Household, Private Topics included", async () => {
      const { topics, topicsRepository, add } = makeTestTopics();
      await add(alex, "Plan a weekend away");
      await add(sam, "Alex's birthday surprise", true);

      await topics.householdData.deleteHouseholdData(alexAndSam);

      expect(await topicsRepository.topicsOf(alexAndSam.id)).toEqual([]);
    });
  });
});
