import { ActionItemId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { processingLease } from "../meetings/core";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "../summaries/fake-summaries-repository";
import {
  alexAndSam,
  alexId,
  alexIdentity as alex,
  jordanAndRiley,
  jordanId,
  jordanIdentity as jordan,
  samId,
} from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import { makeFakeActionItemsRepository } from "./fake-action-items-repository";
import { makeActionItems } from "./shell";

const now = new Date("2026-11-21T09:30:00.000Z");
const stranger = { provider: "apple", subject: "apple-stranger" } as const;
const callTheInsurer = { text: "Call the insurer", owner: samId, dueOn: "2026-12-01" };
const pickUpTheDryCleaning = { text: "Pick up the dry cleaning", owner: jordanId, dueOn: null };

const makeTestActionItems = () => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const summariesRepository = makeFakeSummariesRepository({ meetingsRepository });
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const actionItemsRepository = makeFakeActionItemsRepository({ householdsRepository });
  const actionItems = makeActionItems({
    householdsRepository,
    summariesRepository,
    actionItemsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
  });

  const holdASummarizedMeeting = async () => {
    const meeting = { id: firstMeetingId, householdId: alexAndSam.id, status: "uploaded", startedAt: now } as const;
    const lease = processingLease(now);
    const summary = summaryFixture(meeting, now.toISOString(), 1);
    await meetingsRepository.add(meeting);
    await meetingsRepository.startProcessing(alexAndSam.id, meeting.id, lease);
    await summariesRepository.save(summary, lease);
    await meetingsRepository.endProcessing(alexAndSam.id, meeting.id, lease, { status: "summarized" });
    return summary;
  };

  const listedFor = async (identity: typeof alex) => {
    const listed = await actionItems.listActionItemsFor(identity);
    if (!listed.ok) throw new Error(listed.error);
    return listed.value.actionItems;
  };

  return { actionItems, actionItemsRepository, holdASummarizedMeeting, listedFor };
};

describe("ActionItems", () => {
  it("lists an ActionItem added by hand with no Meeting behind it, only for its Household", async () => {
    const { actionItems, listedFor } = makeTestActionItems();

    const added = await actionItems.addActionItemFor(alex, callTheInsurer);

    const view = {
      id: expect.any(String),
      ...callTheInsurer,
      owner: { kind: "member", memberId: samId },
      addedByHand: true,
    };
    expect(added).toEqual({ ok: true, value: view });
    expect(await listedFor(alex)).toEqual([view]);
    expect(await listedFor(jordan)).toEqual([]);
  });

  it("lists a Meeting's ActionItems beside those added by hand", async () => {
    const { actionItems, holdASummarizedMeeting, listedFor } = makeTestActionItems();
    const summary = await holdASummarizedMeeting();
    await actionItems.addActionItemFor(alex, callTheInsurer);

    expect((await listedFor(alex)).map(({ text }) => text)).toEqual([
      ...summary.actionItems.map(({ text }) => text),
      "Call the insurer",
    ]);
  });

  it("adds nothing for an owner in another Household", async () => {
    const { actionItems, listedFor } = makeTestActionItems();

    expect(await actionItems.addActionItemFor(alex, pickUpTheDryCleaning)).toEqual({
      ok: false,
      error: "member-not-in-household",
    });
    expect(await listedFor(alex)).toEqual([]);
    expect(await listedFor(jordan)).toEqual([]);
  });

  it("takes an ActionItem off the list once it's done, and puts it back when it's reopened", async () => {
    const { actionItems, holdASummarizedMeeting, listedFor } = makeTestActionItems();
    await holdASummarizedMeeting();
    await actionItems.addActionItemFor(alex, callTheInsurer);
    const everything = await listedFor(alex);

    for (const { id } of everything) {
      expect(await actionItems.markActionItemDoneFor(alex, id)).toEqual({ ok: true, value: undefined });
      expect(await listedFor(alex)).toEqual(everything.filter((each) => each.id !== id));

      expect(await actionItems.reopenActionItemFor(alex, id)).toEqual({ ok: true, value: undefined });
      expect(await listedFor(alex)).toEqual(everything);
    }
  });

  it("never changes, removes, marks done or reopens another Household's ActionItem", async () => {
    const { actionItems, listedFor } = makeTestActionItems();
    const jordans = await actionItems.addActionItemFor(jordan, pickUpTheDryCleaning);
    if (!jordans.ok) throw new Error(jordans.error);
    const notFound = { ok: false, error: "action-item-not-found" };

    expect(await actionItems.markActionItemDoneFor(alex, jordans.value.id)).toEqual(notFound);
    expect(await actionItems.reopenActionItemFor(alex, jordans.value.id)).toEqual(notFound);
    expect(await actionItems.editActionItemFor(alex, jordans.value.id, callTheInsurer)).toEqual(notFound);
    expect(await actionItems.removeActionItemFor(alex, jordans.value.id)).toEqual(notFound);
    expect(await listedFor(jordan)).toEqual([jordans.value]);
  });

  it("changes the text, owner and due date of one added by hand, where it stands in the list", async () => {
    const { actionItems, listedFor } = makeTestActionItems();
    await actionItems.addActionItemFor(alex, callTheInsurer);
    await actionItems.addActionItemFor(alex, { ...callTheInsurer, text: "Book the cabin" });
    const [insurer, cabin] = await listedFor(alex);
    if (!insurer) throw new Error("Nothing was added");

    const edited = await actionItems.editActionItemFor(alex, insurer.id, {
      text: "Call the bank",
      owner: alexId,
      dueOn: null,
    });

    const callTheBank = {
      id: insurer.id,
      text: "Call the bank",
      owner: { kind: "member", memberId: alexId },
      dueOn: null,
      addedByHand: true,
    };
    expect(edited).toEqual({ ok: true, value: callTheBank });
    expect(await listedFor(alex)).toEqual([callTheBank, cabin]);
  });

  it("removes one added by hand for good, even when it's done, leaving nothing of it in the export", async () => {
    const { actionItems, listedFor } = makeTestActionItems();
    const added = await actionItems.addActionItemFor(alex, callTheInsurer);
    if (!added.ok) throw new Error(added.error);
    await actionItems.markActionItemDoneFor(alex, added.value.id);

    expect(await actionItems.removeActionItemFor(alex, added.value.id)).toEqual({ ok: true, value: undefined });

    expect(await listedFor(alex)).toEqual([]);
    expect(await actionItems.householdData.exportHouseholdData(alexAndSam)).toEqual({
      addedByHand: [],
      done: [],
      chosenOwners: [],
    });
    expect(await actionItems.removeActionItemFor(alex, added.value.id)).toEqual({
      ok: false,
      error: "action-item-not-found",
    });
  });

  it("leaves a Meeting's ActionItems as its Summary has them", async () => {
    const { actionItems, holdASummarizedMeeting, listedFor } = makeTestActionItems();
    await holdASummarizedMeeting();
    const fromTheMeeting = await listedFor(alex);
    const refused = { ok: false, error: "action-item-from-a-meeting" };

    for (const { id } of fromTheMeeting) {
      expect(await actionItems.editActionItemFor(alex, id, callTheInsurer)).toEqual(refused);
      expect(await actionItems.removeActionItemFor(alex, id)).toEqual(refused);
    }
    expect(fromTheMeeting.length).toBeGreaterThan(0);
    expect(await listedFor(alex)).toEqual(fromTheMeeting);
  });

  it("gives a Meeting's ActionItem to one Member, then the other", async () => {
    const { actionItems, holdASummarizedMeeting, listedFor } = makeTestActionItems();
    const cabin = (await holdASummarizedMeeting()).actionItems[0];
    if (!cabin) throw new Error("The Meeting has an ActionItem");
    const ownerListed = async () => (await listedFor(alex)).find(({ id }) => id === cabin.id)?.owner;
    expect(await ownerListed()).toEqual({ kind: "speaker", speaker: "Speaker 2" });

    expect(await actionItems.chooseActionItemOwnerFor(alex, cabin.id, samId)).toEqual({ ok: true, value: undefined });
    expect(await ownerListed()).toEqual({ kind: "member", memberId: samId });

    await actionItems.chooseActionItemOwnerFor(alex, cabin.id, alexId);
    expect(await ownerListed()).toEqual({ kind: "member", memberId: alexId });
  });

  it("gives a done ActionItem to a Member, who has it once it's reopened", async () => {
    const { actionItems, holdASummarizedMeeting, listedFor } = makeTestActionItems();
    const cabin = (await holdASummarizedMeeting()).actionItems[0];
    if (!cabin) throw new Error("The Meeting has an ActionItem");
    await actionItems.markActionItemDoneFor(alex, cabin.id);

    expect(await actionItems.chooseActionItemOwnerFor(alex, cabin.id, samId)).toEqual({ ok: true, value: undefined });
    expect((await listedFor(alex)).map(({ id }) => id)).not.toContain(cabin.id);

    await actionItems.reopenActionItemFor(alex, cabin.id);
    expect((await listedFor(alex)).find(({ id }) => id === cabin.id)?.owner).toEqual({ kind: "member", memberId: samId });
  });

  it("stores nothing when it refuses an owner, and leaves the ones already chosen", async () => {
    const { actionItems, actionItemsRepository, holdASummarizedMeeting } = makeTestActionItems();
    const cabin = (await holdASummarizedMeeting()).actionItems[0];
    const alexsErrand = await actionItems.addActionItemFor(alex, callTheInsurer);
    if (!cabin || !alexsErrand.ok) throw new Error("Alex and Sam have a Meeting's ActionItem and one added by hand");
    const madeUpId = ActionItemId.parse("5f000000-0000-4000-8000-000000000001");
    await actionItems.chooseActionItemOwnerFor(alex, cabin.id, samId);

    const refusals = [
      await actionItems.chooseActionItemOwnerFor(alex, madeUpId, alexId),
      await actionItems.chooseActionItemOwnerFor(jordan, cabin.id, jordanId),
      await actionItems.chooseActionItemOwnerFor(jordan, alexsErrand.value.id, jordanId),
      await actionItems.chooseActionItemOwnerFor(alex, alexsErrand.value.id, alexId),
      await actionItems.chooseActionItemOwnerFor(alex, cabin.id, jordanId),
    ];

    expect(refusals.map((refused) => !refused.ok && refused.error)).toEqual([
      "action-item-not-found",
      "action-item-not-found",
      "action-item-not-found",
      "action-item-added-by-hand",
      "member-not-in-household",
    ]);
    expect(await actionItemsRepository.chosenOwners(alexAndSam.id)).toEqual([{ id: cabin.id, memberId: samId }]);
    expect(await actionItemsRepository.chosenOwners(jordanAndRiley.id)).toEqual([]);
  });

  it("does nothing for someone without a Household", async () => {
    const { actionItems } = makeTestActionItems();
    const notSetUp = { ok: false, error: "household-not-set-up" };

    expect(await actionItems.listActionItemsFor(stranger)).toEqual(notSetUp);
    expect(await actionItems.addActionItemFor(stranger, callTheInsurer)).toEqual(notSetUp);
    const anyId = ActionItemId.parse("4e000000-0000-4000-8000-000000000001");
    expect(await actionItems.markActionItemDoneFor(stranger, anyId)).toEqual(notSetUp);
    expect(await actionItems.reopenActionItemFor(stranger, anyId)).toEqual(notSetUp);
    expect(await actionItems.editActionItemFor(stranger, anyId, callTheInsurer)).toEqual(notSetUp);
    expect(await actionItems.removeActionItemFor(stranger, anyId)).toEqual(notSetUp);
    expect(await actionItems.chooseActionItemOwnerFor(stranger, anyId, samId)).toEqual(notSetUp);
  });
});
