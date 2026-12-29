import { err, ok, WaitingJoinId } from "@lovekeep/shared";
import {
  afterHouseholdRechecked,
  afterInviteCancelled,
  afterInviteLoaded,
  afterInviteMade,
  afterShared,
  afterJoinAnswered,
  afterReloaded,
  inviteCardOnHome,
  inviteCheckWaitMs,
  NOT_LOADED_YET,
  offersJoining,
  someoneIsWaiting,
  spokenJoinCode,
  usedAgain,
  withoutNote,
  type HeldInvite,
} from "./inviting";

const NEXT_SATURDAY = "2026-11-28T15:00:00.000Z";
const NEXT_SUNDAY = "2026-11-29T15:00:00.000Z";
const CODE = "7KQ2M-X9D4T";

const NO_CODE: HeldInvite = { shown: { kind: "no-code" } };
const CODE_SHOWN: HeldInvite = { shown: { kind: "code-out", expiresAt: NEXT_SATURDAY, joinCode: CODE } };

const JOIN = { id: WaitingJoinId.parse("9e5b7c6d-8a9f-4e0a-8b1c-3d4e5f6a7b8c"), redeemedAt: "2026-11-21T15:30:00.000Z" };
const SOMEONE_WAITING: HeldInvite = {
  shown: { kind: "someone-waiting", waitingJoin: JOIN, expiresAt: NEXT_SATURDAY, joinCode: CODE },
  firstWaitingId: JOIN.id,
};

describe("afterHouseholdRechecked", () => {
  const codeEnded = afterInviteLoaded(CODE_SHOWN, err("no-household-invite"));

  it("says the code has ended once the Household shows nobody joined", () => {
    expect(afterHouseholdRechecked(CODE_SHOWN, codeEnded, ok(undefined))).toEqual({
      shown: { kind: "no-code" },
      note: "invite.codeEnded",
    });
  });

  it("concludes nothing while the Household can't be loaded, since the partner may have joined", () => {
    expect(afterHouseholdRechecked(CODE_SHOWN, codeEnded, err("unreachable"))).toEqual({
      ...CODE_SHOWN,
      note: "common.unreachable",
    });
  });
});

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

  it("stops saying Lovekeep can't be reached once it has been", () => {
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

  it("keeps the code on screen when a later check can't reach Lovekeep, and says so when the first can't", () => {
    expect(afterInviteLoaded(CODE_SHOWN, err("unreachable")).held).toEqual(CODE_SHOWN);
    expect(afterInviteLoaded(NOT_LOADED_YET, err("unreachable")).held).toEqual({ shown: { kind: "unreachable" } });
  });

  it.each(["signed-out", "household-not-set-up"] as const)(
    "leaves the screen as it was, with what was last said, after %s, which the session handles",
    (error) => {
      const said = { ...CODE_SHOWN, note: "invite.shareFailed" } as const;
      expect(afterInviteLoaded(said, err(error))).toEqual({ held: said, householdMayHaveChanged: false });
    },
  );
});

describe("a waiting join", () => {
  it("is asked about once someone uses the code", () => {
    expect(afterInviteLoaded(CODE_SHOWN, ok({ expiresAt: NEXT_SATURDAY, waitingJoin: JOIN })).held).toEqual(
      SOMEONE_WAITING,
    );
  });

  it("leaves the code on screen, still working, when it's withdrawn", () => {
    expect(afterInviteLoaded(SOMEONE_WAITING, ok({ expiresAt: NEXT_SATURDAY })).held).toEqual({
      ...CODE_SHOWN,
      note: "invite.codeStillWorks",
      firstWaitingId: JOIN.id,
    });
  });

  describe("when another person takes the first one's place", () => {
    const another = { id: WaitingJoinId.parse("1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f"), redeemedAt: JOIN.redeemedAt };
    const nobody = ok({ expiresAt: NEXT_SATURDAY });
    const someoneElse = ok({ expiresAt: NEXT_SATURDAY, waitingJoin: another });
    const load = (held: HeldInvite, loaded: Parameters<typeof afterInviteLoaded>[1]) =>
      afterInviteLoaded(held, loaded).held;
    const taken = load(SOMEONE_WAITING, someoneElse);

    it("says the code has been used again, on every later check too, and never about the first", () => {
      expect([SOMEONE_WAITING, taken, load(taken, someoneElse)].map(usedAgain)).toEqual([false, true, true]);
    });

    it("says so when a check found nobody waiting in between", () => {
      const between = load(SOMEONE_WAITING, nobody);
      expect(usedAgain(between)).toBe(false);
      expect(usedAgain(load(between, someoneElse))).toBe(true);
    });

    it("goes on saying so through an answer or a check that can't reach Lovekeep", () => {
      const answered = afterJoinAnswered(withoutNote(taken), "confirm", err("unreachable"));
      if (answered.kind !== "settled") throw new Error(answered.kind);
      const { held } = answered.step;
      const missed = load(held, err("unreachable"));
      expect(held.note).toBe("common.unreachable");
      expect([held, missed, load(missed, someoneElse)].map(usedAgain)).toEqual([true, true, true]);
    });

    it("goes on knowing it after a cancel or a new code that can't reach Lovekeep", () => {
      const between = load(SOMEONE_WAITING, nobody);
      const failed = [
        afterInviteCancelled(between, err("unreachable")),
        afterInviteMade(between, err("unreachable")),
        afterReloaded(between, err("unreachable")),
      ];
      expect(failed.map(({ held }) => usedAgain(load(held, someoneElse)))).toEqual([true, true, true]);
    });

    it("starts again with a new code, wherever it was made, and once a code is cancelled or has ended", () => {
      const onANewCode = ok({ expiresAt: NEXT_SUNDAY, waitingJoin: another });
      const made = afterInviteMade(taken, ok({ joinCode: CODE, expiresAt: NEXT_SUNDAY })).held;
      const cancelled = afterInviteCancelled(taken, ok(undefined)).held;
      const ended = load(taken, err("no-household-invite"));
      expect([taken, made, cancelled, ended].map((held) => usedAgain(load(held, onANewCode)))).toEqual([
        false,
        false,
        false,
        false,
      ]);
      expect([made, cancelled, ended].map(({ firstWaitingId }) => firstWaitingId)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    });
  });

  it("has the Household looked at again once confirmed", () => {
    expect(afterJoinAnswered(SOMEONE_WAITING, "confirm", ok(undefined))).toEqual({
      kind: "settled",
      step: { held: SOMEONE_WAITING, householdMayHaveChanged: true },
    });
  });

  it("ends the code once declined, and says so", () => {
    expect(afterJoinAnswered(SOMEONE_WAITING, "decline", ok(undefined))).toEqual({
      kind: "settled",
      step: { held: { ...NO_CODE, note: "invite.declined" }, householdMayHaveChanged: false },
    });
  });

  it.each(["confirm", "decline"] as const)("is loaded again when a %s finds nobody waiting", (answer) => {
    expect(afterJoinAnswered(SOMEONE_WAITING, answer, err("no-waiting-join"))).toEqual({ kind: "reload" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)(
    "stays on screen, saying nothing, after %s, which the session handles",
    (error) => {
      const said = { ...SOMEONE_WAITING, note: "common.unreachable" } as const;
      expect(afterJoinAnswered(said, "confirm", err(error))).toEqual({
        kind: "settled",
        step: { held: SOMEONE_WAITING, householdMayHaveChanged: false },
      });
    },
  );

  it("may have been confirmed already when nothing is left on loading again", () => {
    expect(afterReloaded(SOMEONE_WAITING, err("no-household-invite"))).toEqual({
      held: { ...NO_CODE, note: "invite.codeEnded" },
      householdMayHaveChanged: true,
    });
  });

  it("stays on screen, with why, when Lovekeep can't be reached", () => {
    const unreachable = { ...SOMEONE_WAITING, note: "common.unreachable" };
    expect(afterJoinAnswered(SOMEONE_WAITING, "confirm", err("unreachable"))).toEqual({
      kind: "settled",
      step: { held: unreachable, householdMayHaveChanged: false },
    });
    expect(afterReloaded(SOMEONE_WAITING, err("unreachable")).held).toEqual(unreachable);
  });

  it("is known on Home only once Lovekeep has answered", () => {
    expect(someoneIsWaiting(ok({ expiresAt: NEXT_SATURDAY, waitingJoin: JOIN }))).toBe(true);
    expect(someoneIsWaiting(err("no-household-invite"))).toBe(false);
    expect(someoneIsWaiting(err("unreachable"))).toBeUndefined();
    expect(someoneIsWaiting("not-asked")).toBe(false);
  });

  it.each([
    { partnerLinked: false, someoneWaiting: true, card: "someone-waiting" },
    { partnerLinked: false, someoneWaiting: false, card: "offer" },
    { partnerLinked: true, someoneWaiting: true, card: undefined },
    { partnerLinked: true, someoneWaiting: false, card: undefined },
  ])("leaves Home showing $card when linked is $partnerLinked and waiting is $someoneWaiting", ({ card, ...couple }) => {
    expect(inviteCardOnHome(couple)).toBe(card);
  });
});

describe("afterInviteMade", () => {
  it("shows the new code", () => {
    expect(afterInviteMade(NO_CODE, ok({ joinCode: CODE, expiresAt: NEXT_SATURDAY })).held).toEqual(CODE_SHOWN);
  });

  it.each([
    ["rate-limited", "invite.tooManyCodes"],
    ["household-being-deleted", "invite.householdBeingDeleted"],
    ["unreachable", "common.unreachable"],
  ] as const)("keeps the code there was after %s, and says why there's no new one", (error, note) => {
    expect(afterInviteMade(CODE_SHOWN, err(error)).held).toEqual({ ...CODE_SHOWN, note });
  });

  it("has the Household looked at again when the partner has already joined", () => {
    expect(afterInviteMade(NO_CODE, err("every-member-linked")).householdMayHaveChanged).toBe(true);
  });

  it("has the Household looked at again when more than one Member is waiting to be linked", () => {
    expect(afterInviteMade(NO_CODE, err("several-members-unlinked"))).toEqual({
      held: NO_CODE,
      householdMayHaveChanged: true,
    });
  });

  it.each(["signed-out", "household-not-set-up"] as const)(
    "keeps the code there was, saying nothing, after %s, which the session handles",
    (error) => {
      const said = { ...CODE_SHOWN, note: "common.unreachable" } as const;
      expect(afterInviteMade(said, err(error))).toEqual({ held: CODE_SHOWN, householdMayHaveChanged: false });
    },
  );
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

  it("keeps the code when Lovekeep can't be reached", () => {
    expect(afterInviteCancelled(CODE_SHOWN, err("unreachable")).held).toEqual({
      ...CODE_SHOWN,
      note: "common.unreachable",
    });
  });

  it.each(["signed-out", "household-not-set-up"] as const)(
    "keeps the code, saying nothing, after %s, which the session handles",
    (error) => {
      const said = { ...CODE_SHOWN, note: "common.unreachable" } as const;
      expect(afterInviteCancelled(said, err(error))).toEqual({ held: CODE_SHOWN, householdMayHaveChanged: false });
    },
  );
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

it("offers joining with a partner's code beside inviting, but not while someone waits for an answer", () => {
  expect([NO_CODE, CODE_SHOWN, SOMEONE_WAITING, NOT_LOADED_YET].map(offersJoining)).toEqual([true, true, false, false]);
});

it("reads a code out one letter at a time", () => {
  expect(spokenJoinCode(CODE)).toBe("7 K Q 2 M, X 9 D 4 T");
});
