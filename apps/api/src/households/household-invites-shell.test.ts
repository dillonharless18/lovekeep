import { err, ok, type WaitingJoinId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexIdentity, jordanAndRiley, jordanIdentity, rileyId, samId } from "../testing/households";
import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeFakeJoinCodeGenerator } from "./fake-join-code-generator";
import { makeHouseholdInvites } from "./household-invites-shell";
import type { HouseholdInvitesRepository } from "./ports";

const sam: Identity = { provider: "google", subject: "google-sam" };
const stranger: Identity = { provider: "google", subject: "google-stranger" };

const createdAt = new Date("2026-12-23T18:00:00.000Z");
const aDayLater = new Date("2026-12-24T18:00:00.000Z");
const sevenDaysLater = new Date("2026-12-30T18:00:00.000Z");

type Repositories = {
  readonly householdsRepository: ReturnType<typeof makeFakeHouseholdsRepository>;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
};

const makeTestInvites = (
  overriddenInvites: (repositories: Repositories) => Partial<HouseholdInvitesRepository> = () => ({}),
) => {
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const householdInvitesRepository = makeFakeHouseholdInvitesRepository({ householdsRepository });
  const clock = makeFakeClock(createdAt);
  const invites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository: {
      ...householdInvitesRepository,
      ...overriddenInvites({ householdsRepository, householdInvitesRepository }),
    },
    joinCodeGenerator: makeFakeJoinCodeGenerator(),
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  const createdCode = async () => {
    const created = await invites.createHouseholdInviteFor(alexIdentity);
    if (!created.ok) throw new Error(created.error);
    return created.value.joinCode;
  };
  const waitingJoinId = async () => {
    const viewed = await invites.householdInviteFor(alexIdentity);
    if (!viewed.ok || !viewed.value.waitingJoin) throw new Error("nobody is waiting");
    return viewed.value.waitingJoin.id;
  };
  return { invites, householdsRepository, householdInvitesRepository, clock, createdCode, waitingJoinId };
};

describe("createHouseholdInviteFor", () => {
  it("gives the Household's linked Member a join code that lasts seven days", async () => {
    const { invites } = makeTestInvites();

    expect(await invites.createHouseholdInviteFor(alexIdentity)).toEqual(
      ok({ joinCode: "11111-11111", expiresAt: sevenDaysLater.toISOString() }),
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
    const { invites, householdsRepository } = makeTestInvites();
    expect(await invites.createHouseholdInviteFor(sam)).toEqual(err("household-not-set-up"));

    householdsRepository.linkIdentity(alexAndSam.id, samId, sam);

    expect(await invites.createHouseholdInviteFor(alexIdentity)).toEqual(err("every-member-linked"));
  });

  it("gives no code when the partner is linked while the invite is being made", async () => {
    const householdsRepository = makeFakeHouseholdsRepository([alexAndSam]);
    const invites = makeHouseholdInvites({
      householdsRepository,
      householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository }),
      joinCodeGenerator: {
        newJoinCode: () => {
          householdsRepository.linkIdentity(alexAndSam.id, samId, sam);
          return makeFakeJoinCodeGenerator().newJoinCode();
        },
      },
      idGenerator: makeFakeIdGenerator(),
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
  it("leaves the joiner waiting outside the Household, however they typed the code", async () => {
    const { invites, householdsRepository, householdInvitesRepository, createdCode } = makeTestInvites();
    await createdCode();

    expect(await invites.redeemJoinCodeFor(sam, " iiiii lllll ")).toEqual(ok(undefined));

    const invite = await householdInvitesRepository.findByHousehold(alexAndSam.id);
    expect(invite?.waitingJoin).toMatchObject({ joiner: sam, redeemedAt: createdAt });
    expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
  });

  it("refuses a second person while the first is waiting", async () => {
    const { invites, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    await invites.redeemJoinCodeFor(sam, joinCode);

    expect(await invites.redeemJoinCodeFor(stranger, joinCode)).toEqual(err("join-code-not-valid"));
  });

  it("answers a live code like a dead one when the person's own wait is recorded while it looks", async () => {
    const redeemRacingTheirOwn = async (guess: "live" | "dead") => {
      let recordTheirOwnWait = async () => {};
      const { invites, createdCode } = makeTestInvites(({ householdInvitesRepository }) => ({
        findByJoiner: async (joiner) => {
          const invite = await householdInvitesRepository.findByJoiner(joiner);
          await recordTheirOwnWait();
          return invite;
        },
      }));
      const theirOwnCode = await createdCode();
      const live = await invites.createHouseholdInviteFor(jordanIdentity);
      if (!live.ok) throw new Error(live.error);
      recordTheirOwnWait = async () => {
        recordTheirOwnWait = async () => {};
        expect(await invites.redeemJoinCodeFor(stranger, theirOwnCode)).toEqual(ok(undefined));
      };

      const answer = await invites.redeemJoinCodeFor(stranger, guess === "live" ? live.value.joinCode : "ZZZZZ-ZZZZZ");

      expect((await invites.joinProgressFor(stranger)).status).toBe("waiting");
      expect(await invites.householdInviteFor(jordanIdentity)).toEqual(ok({ expiresAt: live.value.expiresAt }));
      return answer;
    };

    expect(await redeemRacingTheirOwn("live")).toEqual(err("join-code-not-valid"));
    expect(await redeemRacingTheirOwn("dead")).toEqual(err("join-code-not-valid"));
  });

  it("refuses a code once seven days have passed", async () => {
    const { invites, clock, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    clock.set(sevenDaysLater);

    expect(await invites.redeemJoinCodeFor(sam, joinCode)).toEqual(err("join-code-not-valid"));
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

describe("redeemJoinCodeWhileSignedIn", () => {
  const sessionLookupFailure = new Error("sessions unreachable");

  it("leaves nobody to confirm when it can't tell whether the person is still signed in", async () => {
    const { invites, createdCode, waitingJoinId } = makeTestInvites();
    const joinCode = await createdCode();
    const recorded: WaitingJoinId[] = [];

    const redeeming = invites.redeemJoinCodeWhileSignedIn(sam, joinCode, async () => {
      recorded.push(await waitingJoinId());
      throw sessionLookupFailure;
    });

    await expect(redeeming).rejects.toBe(sessionLookupFailure);
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(ok({ expiresAt: sevenDaysLater.toISOString() }));
    expect(recorded).toHaveLength(1);
    for (const id of recorded) {
      expect(await invites.confirmWaitingJoinFor(alexIdentity, id)).toEqual(err("no-waiting-join"));
    }
    expect(await invites.redeemJoinCodeWhileSignedIn(sam, joinCode, async () => true)).toEqual(ok(undefined));
  });

  it("still reports the failed lookup when the withdrawal fails too", async () => {
    const { invites, householdInvitesRepository, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    householdInvitesRepository.simulateWithdrawOutage(new Error("invites unreachable"));

    const redeeming = invites.redeemJoinCodeWhileSignedIn(sam, joinCode, async () => {
      throw sessionLookupFailure;
    });

    await expect(redeeming).rejects.toBe(sessionLookupFailure);
  });
});

describe("householdInviteFor", () => {
  it("shows the inviter their live invite, and when someone used its code", async () => {
    const { invites, clock, createdCode, waitingJoinId } = makeTestInvites();
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(err("no-household-invite"));
    const joinCode = await createdCode();
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(ok({ expiresAt: sevenDaysLater.toISOString() }));

    clock.set(aDayLater);
    await invites.redeemJoinCodeFor(sam, joinCode);

    expect(await invites.householdInviteFor(alexIdentity)).toEqual(
      ok({
        expiresAt: sevenDaysLater.toISOString(),
        waitingJoin: { id: await waitingJoinId(), redeemedAt: aDayLater.toISOString() },
      }),
    );
  });

  it("shows no invite once it has expired, whether or not someone is waiting", async () => {
    const { invites, clock, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    clock.set(sevenDaysLater);
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(err("no-household-invite"));

    clock.set(createdAt);
    await invites.redeemJoinCodeFor(sam, joinCode);
    clock.set(sevenDaysLater);
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(err("no-household-invite"));
  });

  it("shows nothing to the joiner or to another Household", async () => {
    const { invites, createdCode } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());

    expect(await invites.householdInviteFor(sam)).toEqual(err("household-not-set-up"));
    expect(await invites.householdInviteFor(jordanIdentity)).toEqual(err("no-household-invite"));
  });
});

describe("confirmWaitingJoinFor", () => {
  it("lets the joiner into the Household as its invited Member", async () => {
    const { invites, householdsRepository, createdCode, waitingJoinId } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());

    expect(await invites.confirmWaitingJoinFor(alexIdentity, await waitingJoinId())).toEqual(ok(undefined));

    expect((await householdsRepository.findByIdentity(sam))?.members).toEqual([
      alexAndSam.members[0],
      { id: samId, name: "Sam", identity: sam },
    ]);
  });

  it("refuses everyone but the Household's linked Members, the joiner included", async () => {
    const { invites, householdsRepository, createdCode, waitingJoinId } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());
    const samsJoin = await waitingJoinId();

    expect(await invites.confirmWaitingJoinFor(sam, samsJoin)).toEqual(err("household-not-set-up"));
    expect(await invites.confirmWaitingJoinFor(jordanIdentity, samsJoin)).toEqual(err("no-waiting-join"));

    expect(await householdsRepository.findByIdentity(sam)).toBeUndefined();
  });

  it("lets nobody in when the joiner got a Household elsewhere meanwhile, and keeps the code for the partner", async () => {
    const { invites, householdsRepository, createdCode, waitingJoinId } = makeTestInvites();
    const joinCode = await createdCode();
    await invites.redeemJoinCodeFor(stranger, joinCode);
    householdsRepository.linkIdentity(jordanAndRiley.id, rileyId, stranger);

    expect(await invites.confirmWaitingJoinFor(alexIdentity, await waitingJoinId())).toEqual(err("no-waiting-join"));

    expect(await householdsRepository.findById(alexAndSam.id)).toEqual(alexAndSam);
    expect(await invites.redeemJoinCodeFor(sam, joinCode)).toEqual(ok(undefined));
  });

  it("refuses once the invite has expired, been cancelled or been replaced", async () => {
    const endings: readonly ((test: ReturnType<typeof makeTestInvites>) => unknown)[] = [
      ({ clock }) => clock.set(sevenDaysLater),
      ({ invites }) => invites.cancelHouseholdInviteFor(alexIdentity),
      ({ createdCode }) => createdCode(),
    ];
    for (const end of endings) {
      const test = makeTestInvites();
      await test.invites.redeemJoinCodeFor(sam, await test.createdCode());
      const samsJoin = await test.waitingJoinId();

      await end(test);

      expect(await test.invites.confirmWaitingJoinFor(alexIdentity, samsJoin)).toEqual(err("no-waiting-join"));
      expect(await test.householdsRepository.findByIdentity(sam)).toBeUndefined();
    }
  });
});

describe("declineWaitingJoinFor", () => {
  it("turns the joiner away and ends the code, so they can't try again with it", async () => {
    const { invites, householdsRepository, createdCode, waitingJoinId } = makeTestInvites();
    const joinCode = await createdCode();
    await invites.redeemJoinCodeFor(stranger, joinCode);

    expect(await invites.declineWaitingJoinFor(alexIdentity, await waitingJoinId())).toEqual(ok(undefined));

    expect(await invites.joinProgressFor(stranger)).toEqual({ status: "not-waiting" });
    expect(await invites.redeemJoinCodeFor(stranger, joinCode)).toEqual(err("join-code-not-valid"));
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(err("no-household-invite"));
    expect(await householdsRepository.findByIdentity(stranger)).toBeUndefined();
  });

  it("refuses everyone but the Household's linked Members, the joiner included", async () => {
    const { invites, createdCode, waitingJoinId } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());
    const samsJoin = await waitingJoinId();

    expect(await invites.declineWaitingJoinFor(sam, samsJoin)).toEqual(err("household-not-set-up"));
    expect(await invites.declineWaitingJoinFor(jordanIdentity, samsJoin)).toEqual(err("no-waiting-join"));

    expect(await invites.joinProgressFor(sam)).toEqual({ status: "waiting" });
  });

  it("still clears the invite and who was waiting once the invite has expired", async () => {
    const { invites, householdInvitesRepository, clock, createdCode, waitingJoinId } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());
    const samsJoin = await waitingJoinId();
    clock.set(sevenDaysLater);

    expect(await invites.declineWaitingJoinFor(alexIdentity, samsJoin)).toEqual(ok(undefined));

    expect(await householdInvitesRepository.findByHousehold(alexAndSam.id)).toBeUndefined();
  });
});

describe("joinProgressFor", () => {
  it("follows the joiner from not waiting, to waiting, to having a Household", async () => {
    const { invites, createdCode, waitingJoinId } = makeTestInvites();
    expect(await invites.joinProgressFor(sam)).toEqual({ status: "not-waiting" });

    await invites.redeemJoinCodeFor(sam, await createdCode());
    expect(await invites.joinProgressFor(sam)).toEqual({ status: "waiting" });

    await invites.confirmWaitingJoinFor(alexIdentity, await waitingJoinId());
    expect(await invites.joinProgressFor(sam)).toMatchObject({ status: "has-household", household: { id: alexAndSam.id } });
  });

  it("says a joiner isn't waiting once the invite has expired", async () => {
    const { invites, clock, createdCode } = makeTestInvites();
    await invites.redeemJoinCodeFor(sam, await createdCode());
    clock.set(sevenDaysLater);

    expect(await invites.joinProgressFor(sam)).toEqual({ status: "not-waiting" });
  });

  it("never says a joiner isn't waiting when they're confirmed while it looks", async () => {
    const { invites } = makeTestInvites(({ householdsRepository, householdInvitesRepository }) => ({
      findByJoiner: async (joiner) => {
        householdsRepository.linkIdentity(alexAndSam.id, samId, sam);
        await householdInvitesRepository.cancel(alexAndSam.id);
        return householdInvitesRepository.findByJoiner(joiner);
      },
    }));

    expect((await invites.joinProgressFor(sam)).status).toBe("has-household");
  });
});

describe("withdrawWaitingJoinFor", () => {
  it("ends the joiner's own wait and leaves the code working", async () => {
    const { invites, createdCode } = makeTestInvites();
    const joinCode = await createdCode();
    await invites.redeemJoinCodeFor(sam, joinCode);

    expect(await invites.withdrawWaitingJoinFor(stranger)).toEqual(err("no-waiting-join"));
    expect(await invites.withdrawWaitingJoinFor(sam)).toEqual(ok(undefined));

    expect(await invites.joinProgressFor(sam)).toEqual({ status: "not-waiting" });
    expect(await invites.householdInviteFor(alexIdentity)).toEqual(ok({ expiresAt: sevenDaysLater.toISOString() }));
    expect(await invites.redeemJoinCodeFor(sam, joinCode)).toEqual(ok(undefined));
  });

  it("answers the same whether the wait expired or the inviter declined it, and clears an expired one", async () => {
    const expired = makeTestInvites();
    await expired.invites.redeemJoinCodeFor(sam, await expired.createdCode());
    expired.clock.set(sevenDaysLater);
    const declined = makeTestInvites();
    await declined.invites.redeemJoinCodeFor(sam, await declined.createdCode());
    await declined.invites.declineWaitingJoinFor(alexIdentity, await declined.waitingJoinId());

    expect(await expired.invites.withdrawWaitingJoinFor(sam)).toEqual(err("no-waiting-join"));
    expect(await declined.invites.withdrawWaitingJoinFor(sam)).toEqual(err("no-waiting-join"));

    expect(await expired.householdInvitesRepository.findByJoiner(sam)).toBeUndefined();
  });
});
