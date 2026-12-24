import { err, JOIN_CODE_LENGTH, ok, WaitingJoinId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, alexIdentity, alexSamAndRobin, jordanAndRiley, jordanIdentity, samId } from "../testing/households";
import type { Identity } from "../sessions/core";
import { toHouseholdView, type Household } from "./core";
import {
  afterConfirmedOrRaced,
  afterCreatedOrRaced,
  confirmableInvite,
  createHouseholdInvite,
  formatJoinCode,
  joinProgress,
  joinCodeFrom,
  readJoinCode,
  toHouseholdInviteView,
  waitingJoinFor,
  type HouseholdInvite,
  type ReplaceConflict,
  type StoredHouseholdInvite,
} from "./household-invites-core";

const now = new Date("2026-12-23T18:00:00.000Z");
const sevenDaysLater = new Date("2026-12-30T18:00:00.000Z");
const aMomentBefore = (time: Date) => new Date(time.getTime() - 1);

const inviteForSam: HouseholdInvite = {
  householdId: alexAndSam.id,
  memberId: samId,
  expiresAt: sevenDaysLater,
};

const sam: Identity = { provider: "google", subject: "google-sam" };
const stranger: Identity = { provider: "google", subject: "google-stranger" };
const samsJoinId = WaitingJoinId.parse("00000000-0000-4000-8000-000000000001");
const anotherJoinId = WaitingJoinId.parse("00000000-0000-4000-8000-000000000002");
const samWaiting: StoredHouseholdInvite = {
  ...inviteForSam,
  waitingJoin: { id: samsJoinId, joiner: sam, redeemedAt: now },
};

const alexAndLinkedSam: Household = {
  ...alexAndSam,
  members: [
    { id: alexId, name: "Alex", identity: alexIdentity },
    { id: samId, name: "Sam", identity: sam },
  ],
};

describe("createHouseholdInvite", () => {
  it("invites the Household's unlinked Member, for seven days", () => {
    expect(createHouseholdInvite(alexAndSam, now)).toEqual(ok(inviteForSam));
  });

  it("refuses a caller who has no Household", () => {
    expect(createHouseholdInvite(undefined, now)).toEqual(err("household-not-set-up"));
  });

  it("refuses when every Member is already linked", () => {
    expect(createHouseholdInvite(alexAndLinkedSam, now)).toEqual(err("every-member-linked"));
  });

  it("refuses when it can't tell which of several unlinked Members is meant", () => {
    expect(createHouseholdInvite(alexSamAndRobin, now)).toEqual(err("several-members-unlinked"));
  });
});

describe("afterCreatedOrRaced", () => {
  it("says why no invite was made when the Household changed meanwhile", () => {
    const after = (lost: ReplaceConflict) =>
      afterCreatedOrRaced(err(lost), inviteForSam, joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH)));

    expect(after("household-gone")).toEqual(err("household-not-set-up"));
    expect(after("member-already-linked")).toEqual(err("every-member-linked"));
  });
});

describe("waitingJoinFor", () => {
  const redeeming = (input: {
    readonly existing?: Household;
    readonly invite?: StoredHouseholdInvite;
    readonly alreadyAwaited?: StoredHouseholdInvite;
    readonly joiner?: Identity;
    readonly now?: Date;
  }) =>
    waitingJoinFor({
      existing: undefined,
      invite: undefined,
      alreadyAwaited: undefined,
      joiner: sam,
      id: samsJoinId,
      now,
      ...input,
    });

  it("accepts an invite until the moment it expires", () => {
    const justInTime = aMomentBefore(sevenDaysLater);

    expect(redeeming({ invite: inviteForSam, now: justInTime })).toEqual(
      ok({ id: samsJoinId, joiner: sam, redeemedAt: justInTime }),
    );
    expect(redeeming({ invite: inviteForSam, now: sevenDaysLater })).toEqual(err("join-code-not-valid"));
  });

  it("refuses a code no invite has", () => {
    expect(redeeming({})).toEqual(err("join-code-not-valid"));
  });

  it("treats a code someone else is waiting on as any bad code, but lets the same person try again", () => {
    expect(redeeming({ invite: samWaiting, joiner: stranger })).toEqual(err("join-code-not-valid"));
    expect(redeeming({ invite: samWaiting }).ok).toBe(true);
  });

  it("answers any code the same while the joiner waits elsewhere, so it can't tell them a code is live", () => {
    const free = { ...inviteForSam, householdId: jordanAndRiley.id };
    const taken = { ...free, waitingJoin: { id: anotherJoinId, joiner: stranger, redeemedAt: now } };

    expect(redeeming({ alreadyAwaited: samWaiting })).toEqual(err("already-waiting-to-join"));
    for (const invite of [free, taken]) {
      expect(redeeming({ alreadyAwaited: samWaiting, invite })).toEqual(err("already-waiting-to-join"));
    }
  });

  it("isn't held up by the wait the code is for, nor by one that has expired", () => {
    const expired = { ...samWaiting, householdId: jordanAndRiley.id, expiresAt: now };

    expect(redeeming({ alreadyAwaited: samWaiting, invite: samWaiting }).ok).toBe(true);
    expect(redeeming({ alreadyAwaited: expired, invite: inviteForSam }).ok).toBe(true);
  });

  it("refuses a caller who already has another Household, whether or not the code works", () => {
    for (const code of [{ invite: inviteForSam }, {}]) {
      expect(redeeming({ existing: jordanAndRiley, ...code })).toEqual(err("household-already-set-up"));
    }
  });

  it("tells a caller already in the Household the code is for that they're in the right one", () => {
    expect(redeeming({ existing: alexAndSam, invite: inviteForSam })).toEqual(err("already-in-this-household"));
  });
});

describe("toHouseholdInviteView", () => {
  it("shows when the invite ends and when the waiting join was made, and nothing about who is waiting", () => {
    expect(toHouseholdInviteView(inviteForSam, now)).toEqual(ok({ expiresAt: sevenDaysLater.toISOString() }));
    expect(toHouseholdInviteView(samWaiting, now)).toEqual(
      ok({
        expiresAt: sevenDaysLater.toISOString(),
        waitingJoin: { id: samsJoinId, redeemedAt: now.toISOString() },
      }),
    );
  });

  it("shows no invite, and nobody waiting, once it has expired", () => {
    expect(toHouseholdInviteView(samWaiting, sevenDaysLater)).toEqual(err("no-household-invite"));
    expect(toHouseholdInviteView(undefined, now)).toEqual(err("no-household-invite"));
  });
});

describe("confirmableInvite", () => {
  it("accepts the waiting join it names until the moment the invite expires", () => {
    expect(confirmableInvite(samWaiting, samsJoinId, aMomentBefore(sevenDaysLater))).toEqual(ok(undefined));
    expect(confirmableInvite(samWaiting, samsJoinId, sevenDaysLater)).toEqual(err("no-waiting-join"));
  });

  it("refuses when someone else is waiting by now, when nobody is, and when there is no invite", () => {
    expect(confirmableInvite(samWaiting, anotherJoinId, now)).toEqual(err("no-waiting-join"));
    expect(confirmableInvite(inviteForSam, samsJoinId, now)).toEqual(err("no-waiting-join"));
    expect(confirmableInvite(undefined, samsJoinId, now)).toEqual(err("no-waiting-join"));
  });
});

describe("afterConfirmedOrRaced", () => {
  it("doesn't tell the inviter that the joiner has a Household elsewhere", () => {
    expect(afterConfirmedOrRaced(err("identity-already-linked"))).toEqual(err("no-waiting-join"));
  });
});

describe("joinProgress", () => {
  it("shows a joiner who was let in their Household", () => {
    expect(joinProgress({ existing: alexAndLinkedSam, invite: undefined, joiner: sam, now })).toEqual({
      status: "has-household",
      household: toHouseholdView(alexAndLinkedSam, sam),
    });
  });

  it("shows a joiner who set up their own Household while waiting that one, not the one they asked to join", () => {
    const jordanWaiting = { ...inviteForSam, waitingJoin: { id: samsJoinId, joiner: jordanIdentity, redeemedAt: now } };

    expect(joinProgress({ existing: jordanAndRiley, invite: jordanWaiting, joiner: jordanIdentity, now })).toEqual({
      status: "has-household",
      household: toHouseholdView(jordanAndRiley, jordanIdentity),
    });
  });

  it("says only that they're waiting, until the moment the invite expires", () => {
    const progressAt = (time: Date) =>
      joinProgress({ existing: undefined, invite: samWaiting, joiner: sam, now: time });

    expect(progressAt(aMomentBefore(sevenDaysLater))).toEqual({ status: "waiting" });
    expect(progressAt(sevenDaysLater)).toEqual({ status: "not-waiting" });
  });
});

describe("readJoinCode", () => {
  it("reads a code however it was typed", () => {
    for (const typed of ["7K4QM-01XHR", "7k4qm01xhr", " 7K4QM 01XHR ", "7K4QM–01XHR", "7k4qm-oixhr", "7K4QM-OLXHR"]) {
      expect(readJoinCode(typed)).toEqual(ok("7K4QM01XHR"));
    }
  });

  it("refuses text that can't be a code", () => {
    for (const typed of ["", "7K4QM-01XH", "7K4QM-01XHR2", "7K4QM-01XHU", "7K4QM-01XH!"]) {
      expect(readJoinCode(typed)).toEqual(err("join-code-not-valid"));
    }
  });
});

describe("joinCodeFrom", () => {
  it("makes each of the 32 letters and digits equally likely from a random byte", () => {
    const everyByte = Array.from({ length: 256 }, (_, byte) => byte);
    const counts = new Map<string, number>();
    for (const byte of everyByte) {
      const [character = ""] = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(byte));
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }

    expect([...counts.keys()].sort().join("")).toBe("0123456789ABCDEFGHJKMNPQRSTVWXYZ");
    expect(new Set(counts.values())).toEqual(new Set([8]));
  });

  it("makes a code that reads back as itself once shown in two groups", () => {
    const joinCode = joinCodeFrom(Uint8Array.from([7, 19, 4, 23, 20, 0, 1, 29, 17, 24]));

    expect(formatJoinCode(joinCode)).toBe("7K4QM-01XHR");
    expect(readJoinCode(formatJoinCode(joinCode))).toEqual(ok(joinCode));
  });
});
