import { err, JOIN_CODE_LENGTH, ok } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, alexIdentity, alexSamAndRobin, jordanAndRiley, jordanIdentity, samId } from "../testing/households";
import { toHouseholdView, type Household } from "./core";
import {
  afterCreatedOrRaced,
  afterRedeemedOrRaced,
  createHouseholdInvite,
  formatJoinCode,
  joinCodeFrom,
  readJoinCode,
  redeemableInvite,
  type HouseholdInvite,
  type ReplaceConflict,
} from "./household-invites-core";

const now = new Date("2026-12-23T18:00:00.000Z");
const sevenDaysLater = new Date("2026-12-30T18:00:00.000Z");
const aMomentBefore = (time: Date) => new Date(time.getTime() - 1);

const inviteForSam: HouseholdInvite = {
  householdId: alexAndSam.id,
  memberId: samId,
  expiresAt: sevenDaysLater,
};

const alexAndLinkedSam: Household = {
  ...alexAndSam,
  members: [
    { id: alexId, name: "Alex", identity: alexIdentity },
    { id: samId, name: "Sam", identity: jordanIdentity },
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

describe("redeemableInvite", () => {
  it("accepts an invite until the moment it expires", () => {
    const redeemedAt = (time: Date) =>
      redeemableInvite({ existing: undefined, invite: inviteForSam, now: time });

    expect(redeemedAt(aMomentBefore(sevenDaysLater))).toEqual(ok(inviteForSam));
    expect(redeemedAt(sevenDaysLater)).toEqual(err("join-code-not-valid"));
  });

  it("refuses a code no invite has", () => {
    expect(redeemableInvite({ existing: undefined, invite: undefined, now })).toEqual(
      err("join-code-not-valid"),
    );
  });

  it("refuses a caller who already has another Household, whether or not the code works", () => {
    for (const invite of [inviteForSam, undefined]) {
      expect(redeemableInvite({ existing: jordanAndRiley, invite, now })).toEqual(
        err("household-already-set-up"),
      );
    }
  });

  it("tells a caller already in the Household the code is for that they're in the right one", () => {
    expect(redeemableInvite({ existing: alexAndSam, invite: inviteForSam, now })).toEqual(
      err("already-in-this-household"),
    );
  });
});

describe("afterRedeemedOrRaced", () => {
  it("shows the joiner the Household they joined", () => {
    expect(afterRedeemedOrRaced(ok(undefined), alexAndLinkedSam, jordanIdentity)).toEqual(
      ok(toHouseholdView(alexAndLinkedSam, jordanIdentity)),
    );
  });

  it("tells a joiner who was linked elsewhere meanwhile that they already have a Household", () => {
    expect(afterRedeemedOrRaced(err("identity-already-linked"), alexAndSam, jordanIdentity)).toEqual(
      err("household-already-set-up"),
    );
  });

  it("tells a joiner whose code was spent meanwhile", () => {
    expect(afterRedeemedOrRaced(err("join-code-not-valid"), undefined, jordanIdentity)).toEqual(
      err("join-code-not-valid"),
    );
  });

  it("treats the code as dead when the Household was deleted just after joining", () => {
    expect(afterRedeemedOrRaced(ok(undefined), undefined, jordanIdentity)).toEqual(
      err("join-code-not-valid"),
    );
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
