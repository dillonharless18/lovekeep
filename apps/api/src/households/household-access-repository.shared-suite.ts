import {
  DeviceToken,
  err,
  JOIN_CODE_LENGTH,
  joinCodeFrom,
  MAX_OPEN_TOPICS,
  ok,
  TopicId,
  WaitingJoinId,
  type MemberId,
} from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { DeviceTokensRepository } from "../devices/ports";
import type { Identity } from "../sessions/core";
import type { SessionsRepository } from "../sessions/ports";
import { tokensOf } from "../testing/device-tokens";
import {
  alexAndSam,
  alexAndSamLinked,
  alexId,
  alexIdentity,
  alexSamAndRobin,
  jordanAndRiley,
  jordanIdentity,
  rileyId,
  robinId,
  samId,
  samIdentity,
} from "../testing/households";
import { redeemingWhileSignedIn, sessionTokenOf } from "../testing/redeeming";
import type { TopicsRepository } from "../topics/ports";
import type { Household } from "./core";
import type { Leaving } from "./leaving-core";
import type { HouseholdAccessRepository, HouseholdInvitesRepository, HouseholdsRepository } from "./ports";

export type HouseholdAccessSubject = {
  readonly householdAccessRepository: HouseholdAccessRepository;
  readonly householdsRepository: HouseholdsRepository;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly topicsRepository: TopicsRepository;
  readonly deviceTokensRepository: DeviceTokensRepository;
  readonly sessionsRepository: SessionsRepository;
};

const ROUNDS_OF_EACH_RACE = 10;

const consentGivenAt = new Date("2026-12-20T18:00:00.000Z");
const beforeConsent = new Date("2026-12-19T18:00:00.000Z");
const afterConsent = new Date("2026-12-21T18:00:00.000Z");
const redeemedAt = new Date("2026-12-24T18:00:00.000Z");
const expiresAt = new Date("2026-12-30T18:00:00.000Z");

const samLeaving: Leaving = {
  householdId: alexAndSam.id,
  memberId: samId,
  identity: samIdentity,
  revealedUpTo: consentGivenAt,
};
const alexLeaving: Leaving = { ...samLeaving, memberId: alexId, identity: alexIdentity };

const [linkedAlex] = alexAndSamLinked.members;
const afterSamLeft: Household = { ...alexAndSamLinked, members: [linkedAlex, { id: samId, name: "Sam" }] };

const topicBy = (author: MemberId, number: number, privateSince: Date | null) => ({
  id: TopicId.parse(`00000000-0000-4000-8000-${String(number).padStart(12, "0")}`),
  author,
  text: `Topic ${number}`,
  privateSince,
  position: number,
  addedAt: beforeConsent,
});
const samsHidden = topicBy(samId, 1, afterConsent);
const samsRevealed = topicBy(samId, 2, beforeConsent);
const samsShared = topicBy(samId, 3, null);
const alexsHidden = topicBy(alexId, 4, afterConsent);

const codeOf = (byte: number) => joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(byte));
const waitOf = (joiner: Identity, number: number) => ({
  id: WaitingJoinId.parse(`00000000-0000-4000-8000-${String(number).padStart(12, "0")}`),
  joiner,
  redeemedAt,
});
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");
const alexsPhone = DeviceToken.parse("ExponentPushToken[alexs-phone]");

export const describeHouseholdAccessRepository = (
  name: string,
  makeSubject: (households: readonly Household[]) => Promise<HouseholdAccessSubject>,
) => {
  const withBothUsingLovekeep = async () => {
    const subject = await makeSubject([alexAndSamLinked, jordanAndRiley]);
    for (const topic of [samsHidden, samsRevealed, samsShared, alexsHidden]) {
      await subject.topicsRepository.add(alexAndSam.id, { topic, addedBy: topic.author === samId ? samIdentity : alexIdentity, inboxHoldsAtMost: MAX_OPEN_TOPICS });
    }
    for (const [memberId, token] of [[samId, samsPhone], [alexId, alexsPhone]] as const) {
      await subject.deviceTokensRepository.register(alexAndSamLinked, { memberId, token, registeredAt: redeemedAt });
    }
    await subject.sessionsRepository.save("sams-phone", samIdentity);
    await subject.sessionsRepository.save("sams-tablet", samIdentity);
    await subject.sessionsRepository.save("alexs-phone", alexIdentity);
    return subject;
  };

  const everythingKept = async (subject: HouseholdAccessSubject) => ({
    household: await subject.householdsRepository.findById(alexAndSam.id),
    topics: (await subject.topicsRepository.topicsOf(alexAndSam.id)).toSorted((a, b) => a.position - b.position),
    samsDevices: await tokensOf(subject.deviceTokensRepository, samId),
    alexsDevices: await tokensOf(subject.deviceTokensRepository, alexId),
    sessions: await Promise.all(["sams-phone", "sams-tablet", "alexs-phone"].map(subject.sessionsRepository.findIdentity)),
  });

  describe(`HouseholdAccessRepository: ${name}`, () => {
    it("ends only the leaver's access, forgets their email and unrevealed Private Topics, and keeps the rest", async () => {
      const subject = await withBothUsingLovekeep();

      expect(await subject.householdAccessRepository.leave(samLeaving)).toEqual(ok(undefined));

      expect(await everythingKept(subject)).toEqual({
        household: afterSamLeft,
        topics: [samsRevealed, samsShared, alexsHidden],
        samsDevices: [],
        alexsDevices: [alexsPhone],
        sessions: [undefined, undefined, alexIdentity],
      });
      expect(await subject.householdsRepository.findByIdentity(samIdentity)).toBeUndefined();
      expect(await subject.householdsRepository.findById(jordanAndRiley.id)).toEqual(jordanAndRiley);
    });

    it("refuses the last linked Member, and anyone the Member isn't linked to, changing nothing", async () => {
      const subject = await withBothUsingLovekeep();
      const before = await everythingKept(subject);

      for (const identity of [jordanIdentity, alexIdentity, { ...samIdentity, provider: "apple" as const }]) {
        expect(await subject.householdAccessRepository.leave({ ...samLeaving, identity })).toEqual(err("not-linked"));
      }
      expect(await everythingKept(subject)).toEqual(before);

      await subject.householdAccessRepository.leave(samLeaving);
      const oneLinked = await everythingKept(subject);
      expect(await subject.householdAccessRepository.leave(alexLeaving)).toEqual(err("last-linked-member"));
      expect(await subject.householdAccessRepository.leave(samLeaving)).toEqual(err("not-linked"));
      expect(await everythingKept(subject)).toEqual(oneLinked);
    });

    it("ends the Household's invite with its waiting join, and the leaver's own wait elsewhere", async () => {
      const [alex, sam] = alexAndSamLinked.members;
      const threeOfUs: Household = { ...alexSamAndRobin, members: [alex, sam, { id: robinId, name: "Robin" }] };
      const { householdAccessRepository, householdInvitesRepository, sessionsRepository } = await makeSubject([threeOfUs, jordanAndRiley]);
      const invites = redeemingWhileSignedIn(householdInvitesRepository, sessionsRepository);
      await invites.replace({ householdId: threeOfUs.id, memberId: robinId, expiresAt }, codeOf(1));
      await invites.redeem(codeOf(1), waitOf({ provider: "apple", subject: "apple-robin" }, 1));
      const inviteForRiley = { householdId: jordanAndRiley.id, memberId: rileyId, expiresAt };
      await invites.replace(inviteForRiley, codeOf(2));
      await invites.redeem(codeOf(2), waitOf(samIdentity, 2));

      expect(await householdAccessRepository.leave(samLeaving)).toEqual(ok(undefined));

      expect(await invites.findByHousehold(threeOfUs.id)).toBeUndefined();
      expect(await invites.confirm(threeOfUs.id, waitOf(samIdentity, 1).id, redeemedAt)).toEqual(err("no-waiting-join"));
      expect(await invites.findByHousehold(jordanAndRiley.id)).toEqual(inviteForRiley);
    });

    it("lets the leaver be invited back, or join or set up another Household", async () => {
      const subject = await withBothUsingLovekeep();
      const { householdsRepository } = subject;
      const invites = redeemingWhileSignedIn(subject.householdInvitesRepository, subject.sessionsRepository);
      await subject.householdAccessRepository.leave(samLeaving);

      expect(await invites.replace({ householdId: alexAndSam.id, memberId: samId, expiresAt }, codeOf(1))).toEqual(ok(undefined));
      expect(await invites.redeem(codeOf(1), waitOf(samIdentity, 1))).toEqual(ok(undefined));
      expect(await invites.confirm(alexAndSam.id, waitOf(samIdentity, 1).id, redeemedAt)).toEqual(ok(undefined));
      expect((await householdsRepository.findByIdentity(samIdentity))?.id).toBe(alexAndSam.id);

      await subject.householdAccessRepository.leave(samLeaving);
      await invites.replace({ householdId: jordanAndRiley.id, memberId: rileyId, expiresAt }, codeOf(2));
      await invites.redeem(codeOf(2), waitOf(samIdentity, 2));
      expect(await invites.confirm(jordanAndRiley.id, waitOf(samIdentity, 2).id, redeemedAt)).toEqual(ok(undefined));
      expect((await householdsRepository.findByIdentity(samIdentity))?.id).toBe(jordanAndRiley.id);
    });

    it("ends an unlinked person's Sessions and wait together, leaving everyone else's", async () => {
      const { householdAccessRepository, householdInvitesRepository, sessionsRepository } = await makeSubject([alexAndSam]);
      const invites = redeemingWhileSignedIn(householdInvitesRepository, sessionsRepository);
      const inviteForSam = { householdId: alexAndSam.id, memberId: samId, expiresAt };
      await invites.replace(inviteForSam, codeOf(1));
      await invites.redeem(codeOf(1), waitOf(samIdentity, 1));
      await sessionsRepository.save("sams-tablet", samIdentity);
      await sessionsRepository.save("jordans-phone", jordanIdentity);

      expect(await householdAccessRepository.endAccess(jordanIdentity)).toEqual(ok(undefined));
      expect((await invites.findByJoiner(samIdentity))?.householdId).toBe(alexAndSam.id);
      expect(await householdAccessRepository.endAccess(samIdentity)).toEqual(ok(undefined));

      expect(await invites.findByHousehold(alexAndSam.id)).toEqual(inviteForSam);
      for (const token of ["sams-tablet", sessionTokenOf(samIdentity), "jordans-phone"]) {
        expect(await sessionsRepository.findIdentity(token)).toBeUndefined();
      }
    });

    it("ends nobody's access while they're linked, so they stay signed in", async () => {
      const subject = await withBothUsingLovekeep();
      const before = await everythingKept(subject);

      expect(await subject.householdAccessRepository.endAccess(samIdentity)).toEqual(err("linked-meanwhile"));

      expect(await everythingKept(subject)).toEqual(before);
    });

    it("closes a Household to joiners by ending its invite, and says whether anyone else is linked already", async () => {
      const { householdAccessRepository, householdInvitesRepository: invites } = await makeSubject([alexAndSam, jordanAndRiley]);
      const inviteForRiley = { householdId: jordanAndRiley.id, memberId: rileyId, expiresAt };
      await invites.replace({ householdId: alexAndSam.id, memberId: samId, expiresAt }, codeOf(1));
      await invites.replace(inviteForRiley, codeOf(2));

      expect(await householdAccessRepository.closeToJoiners(alexAndSam.id, alexIdentity)).toEqual(ok(undefined));
      expect(await invites.findByHousehold(alexAndSam.id)).toBeUndefined();
      expect(await invites.findByHousehold(jordanAndRiley.id)).toEqual(inviteForRiley);

      const both = await withBothUsingLovekeep();
      expect(await both.householdAccessRepository.closeToJoiners(alexAndSam.id, alexIdentity)).toEqual(err("other-member-linked"));
    });

    it("always leaves one linked Member when the last two leave at once", async () => {
      for (let round = 0; round < ROUNDS_OF_EACH_RACE; round += 1) {
        const { householdAccessRepository, householdsRepository } = await withBothUsingLovekeep();

        const left = await Promise.all([alexLeaving, samLeaving].map(householdAccessRepository.leave));

        expect(left.filter((result) => result.ok)).toHaveLength(1);
        expect(left).toContainEqual(err("last-linked-member"));
        const household = await householdsRepository.findById(alexAndSam.id);
        expect(household?.members.filter(({ identity }) => identity)).toHaveLength(1);
      }
    });
  });
};
