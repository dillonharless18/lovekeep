import { err, ok } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexId, alexIdentity, jordanAndRiley, jordanIdentity, samId } from "../testing/households";
import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeFakeJoinCodeGenerator } from "./fake-join-code-generator";
import { makeHouseholdInvites } from "./household-invites-shell";

const sam: Identity = { provider: "google", subject: "google-sam" };
const stranger: Identity = { provider: "google", subject: "google-stranger" };

const createdAt = new Date("2026-12-23T18:00:00.000Z");
const sevenDaysLater = new Date("2026-12-30T18:00:00.000Z");

const makeTestInvites = () => {
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const clock = makeFakeClock(createdAt);
  const invites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository }),
    joinCodeGenerator: makeFakeJoinCodeGenerator(),
    clock,
  });
  const createdCode = async () => {
    const created = await invites.createHouseholdInviteFor(alexIdentity);
    if (!created.ok) throw new Error(created.error);
    return created.value.joinCode;
  };
  return { invites, householdsRepository, clock, createdCode };
};

describe("createHouseholdInviteFor", () => {
  it("gives the Household's linked Member a join code that lasts seven days", async () => {
    const { invites } = makeTestInvites();

    expect(await invites.createHouseholdInviteFor(alexIdentity)).toEqual(
      ok({ joinCode: "11111-11111", expiresAt: sevenDaysLater }),
    );
  });

  it("replaces the Household's earlier invite, whose code stops working", async () => {
    const { invites, createdCode } = makeTestInvites();
    const earlier = await createdCode();
    const later = await createdCode();

    expect(await invites.redeemJoinCodeFor(sam, earlier)).toEqual(err("join-code-not-valid"));
    expect((await invites.redeemJoinCodeFor(sam, later)).ok).toBe(true);
  });

  it("refuses someone linked to no Household, and a Household whose Members are all linked", async () => {
    const { invites, createdCode } = makeTestInvites();
    expect(await invites.createHouseholdInviteFor(sam)).toEqual(err("household-not-set-up"));

    await invites.redeemJoinCodeFor(sam, await createdCode());

    expect(await invites.createHouseholdInviteFor(alexIdentity)).toEqual(err("every-member-linked"));
  });

  it("gives no code when the partner is linked while the invite is being made", async () => {
    const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
    const invites = makeHouseholdInvites({
      householdsRepository,
      householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository }),
      joinCodeGenerator: {
        newJoinCode: () => {
          householdsRepository.linkMember({ householdId: alexAndSam.id, memberId: samId }, sam);
          return makeFakeJoinCodeGenerator().newJoinCode();
        },
      },
      clock: makeFakeClock(createdAt),
    });

    expect(await invites.createHouseholdInviteFor(alexIdentity)).toEqual(err("every-member-linked"));
  });
});

describe("cancelHouseholdInviteFor", () => {
  it("ends the invite's code", async () => {
    const { invites, createdCode } = makeTestInvites();
    const joinCode = await createdCode();

    expect(await invites.cancelHouseholdInviteFor(alexIdentity)).toEqual(ok(undefined));

    expect(await invites.redeemJoinCodeFor(sam, joinCode)).toEqual(err("join-code-not-valid"));
  });

  it("refuses someone linked to no Household, and leaves another Household's invite alone", async () => {
    const { invites, createdCode } = makeTestInvites();
    const joinCode = await createdCode();

    expect(await invites.cancelHouseholdInviteFor(stranger)).toEqual(err("household-not-set-up"));
    expect(await invites.cancelHouseholdInviteFor(jordanIdentity)).toEqual(err("no-household-invite"));

    expect((await invites.redeemJoinCodeFor(sam, joinCode)).ok).toBe(true);
  });
});

describe("redeemJoinCodeFor", () => {
  it("lands the joiner in the Household as its invited Member, however they typed the code", async () => {
    const { invites, householdsRepository, createdCode } = makeTestInvites();
    await householdsRepository.updateMembers(alexAndSam.id, [{ id: samId, email: "sam@example.com" }]);
    await createdCode();

    expect(await invites.redeemJoinCodeFor(sam, " iiiii lllll ")).toEqual(
      ok({
        id: alexAndSam.id,
        language: "en",
        timeZone: "America/New_York",
        members: [
          { id: alexId, name: "Alex", linked: true, you: false },
          { id: samId, name: "Sam", email: "sam@example.com", linked: true, you: true },
        ],
      }),
    );
  });

  it("works once", async () => {
    const { invites, householdsRepository, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    await invites.redeemJoinCodeFor(sam, joinCode);

    expect(await invites.redeemJoinCodeFor(stranger, joinCode)).toEqual(err("join-code-not-valid"));
    expect(await householdsRepository.findByIdentity(stranger)).toBeUndefined();
  });

  it("refuses a code once seven days have passed, linking no one", async () => {
    const { invites, householdsRepository, clock, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    clock.set(sevenDaysLater);

    expect(await invites.redeemJoinCodeFor(sam, joinCode)).toEqual(err("join-code-not-valid"));
    expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
  });

  it("refuses text that isn't a code", async () => {
    expect(await makeTestInvites().invites.redeemJoinCodeFor(sam, "sam@example.com")).toEqual(
      err("join-code-not-valid"),
    );
  });

  it("refuses a Member of any Household, their own included, and keeps the code for the partner", async () => {
    const { invites, createdCode } = makeTestInvites();
    const joinCode = await createdCode();

    expect(await invites.redeemJoinCodeFor(jordanIdentity, joinCode)).toEqual(err("household-already-set-up"));
    expect(await invites.redeemJoinCodeFor(alexIdentity, joinCode)).toEqual(err("already-in-this-household"));

    expect((await invites.redeemJoinCodeFor(sam, joinCode)).ok).toBe(true);
  });
});
