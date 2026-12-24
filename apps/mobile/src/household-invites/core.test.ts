import { err, ok } from "@kin/shared";
import {
  afterInviteCancelled,
  afterInviteLoaded,
  afterInviteMade,
  afterShared,
  inviteCheckWaitMs,
  NOT_LOADED_YET,
  spokenJoinCode,
  type HeldInvite,
} from "./core";

const NEXT_SATURDAY = "2026-11-28T15:00:00.000Z";
const NEXT_SUNDAY = "2026-11-29T15:00:00.000Z";
const CODE = "7KQ2M-X9D4T";

const NO_CODE: HeldInvite = { shown: { kind: "no-code" } };
const CODE_SHOWN: HeldInvite = { shown: { kind: "code-out", expiresAt: NEXT_SATURDAY, joinCode: CODE } };

describe("afterInviteLoaded", () => {
  it("offers a first code when none is out", () => {
    expect(afterInviteLoaded(NOT_LOADED_YET, err("no-household-invite"))).toEqual({
      held: NO_CODE,
      householdMayHaveChanged: false,
    });
  });

  it("says a code is out, without the code, when it was made earlier", () => {
    expect(afterInviteLoaded(NOT_LOADED_YET, ok({ expiresAt: NEXT_SATURDAY })).held).toEqual({
      shown: { kind: "code-out", expiresAt: NEXT_SATURDAY },
    });
  });

  it("keeps showing the code just made, and what was last said, while it still works", () => {
    const held: HeldInvite = { ...CODE_SHOWN, note: "invite.shareFailed" };
    expect(afterInviteLoaded(held, ok({ expiresAt: NEXT_SATURDAY })).held).toEqual(held);
  });

  it("stops saying Kin can't be reached once it has been", () => {
    const afterwards = afterInviteLoaded({ ...CODE_SHOWN, note: "common.unreachable" }, ok({ expiresAt: NEXT_SATURDAY }));
    expect(afterwards.held).toEqual(CODE_SHOWN);
  });

  it("stops showing a code that another has replaced", () => {
    expect(afterInviteLoaded(CODE_SHOWN, ok({ expiresAt: NEXT_SUNDAY })).held).toEqual({
      shown: { kind: "code-out", expiresAt: NEXT_SUNDAY },
    });
  });

  it("says a code that was out has ended, and has the Household looked at again", () => {
    expect(afterInviteLoaded(CODE_SHOWN, err("no-household-invite"))).toEqual({
      held: { shown: { kind: "no-code" }, note: "invite.codeEnded" },
      householdMayHaveChanged: true,
    });
  });

  it("keeps the code on screen when a later check can't reach Kin, and says so when the first can't", () => {
    expect(afterInviteLoaded(CODE_SHOWN, err("unreachable")).held).toEqual(CODE_SHOWN);
    expect(afterInviteLoaded(NOT_LOADED_YET, err("unreachable")).held).toEqual({ shown: { kind: "unreachable" } });
  });
});

describe("afterInviteMade", () => {
  it("shows the new code", () => {
    expect(afterInviteMade(NO_CODE, ok({ joinCode: CODE, expiresAt: NEXT_SATURDAY })).held).toEqual(CODE_SHOWN);
  });

  it.each([
    ["rate-limited", "invite.tooManyCodes"],
    ["unreachable", "common.unreachable"],
  ] as const)("keeps the code there was after %s, and says why there's no new one", (error, note) => {
    expect(afterInviteMade(CODE_SHOWN, err(error)).held).toEqual({ ...CODE_SHOWN, note });
  });

  it("has the Household looked at again when the partner has already joined", () => {
    expect(afterInviteMade(NO_CODE, err("every-member-linked")).householdMayHaveChanged).toBe(true);
  });
});

describe("afterInviteCancelled", () => {
  it("says nobody can join with the code", () => {
    expect(afterInviteCancelled(CODE_SHOWN, ok(undefined)).held).toEqual({ ...NO_CODE, note: "invite.cancelled" });
  });

  it("has the Household looked at again when the code had already ended, which a join also does", () => {
    expect(afterInviteCancelled(CODE_SHOWN, err("no-household-invite"))).toEqual({
      held: { ...NO_CODE, note: "invite.codeEnded" },
      householdMayHaveChanged: true,
    });
  });

  it("keeps the code when Kin can't be reached", () => {
    expect(afterInviteCancelled(CODE_SHOWN, err("unreachable")).held).toEqual({
      ...CODE_SHOWN,
      note: "common.unreachable",
    });
  });
});

describe("afterShared", () => {
  const SHARE_FAILED: HeldInvite = { ...CODE_SHOWN, note: "invite.shareFailed" };

  it("says when the phone couldn't share, until a share goes through", () => {
    expect(afterShared(CODE_SHOWN, err("share-failed"))).toEqual(SHARE_FAILED);
    expect(afterShared(SHARE_FAILED, ok(undefined))).toEqual(CODE_SHOWN);
  });

  it("keeps the news that the code ended while the share sheet was open", () => {
    const codeEnded: HeldInvite = { ...NO_CODE, note: "invite.codeEnded" };
    expect(afterShared(codeEnded, ok(undefined))).toEqual(codeEnded);
  });
});

describe("inviteCheckWaitMs", () => {
  it("looks at once on opening, every 5 seconds while a code is out, and not at all with none", () => {
    expect([NOT_LOADED_YET, CODE_SHOWN, NO_CODE].map(inviteCheckWaitMs)).toEqual([0, 5000, undefined]);
  });
});

it("reads a code out one letter at a time", () => {
  expect(spokenJoinCode(CODE)).toBe("7 K Q 2 M, X 9 D 4 T");
});
