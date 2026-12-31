import { err, ok } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexAndSamLinked, alexId, alexIdentity, jordanIdentity, samId, samIdentity } from "../testing/households";
import { afterLeftOrRefused, afterLinkedWhileDeleting, checkMayLeave, leaving } from "./leaving-core";

const reveals = [{ memberId: alexId, givenAt: new Date("2026-12-20T18:00:00.000Z") }];

describe("checkMayLeave", () => {
  it("lets a linked Member leave while another is linked", () => {
    expect(checkMayLeave(alexAndSamLinked.members, { memberId: samId, identity: samIdentity })).toEqual(ok(undefined));
  });

  it("refuses a Member who isn't linked, or is linked to someone else", () => {
    expect(checkMayLeave(alexAndSam.members, { memberId: samId, identity: samIdentity })).toEqual(err("not-linked"));
    expect(checkMayLeave(alexAndSamLinked.members, { memberId: samId, identity: jordanIdentity })).toEqual(err("not-linked"));
  });

  it("refuses the last linked Member, whoever else is in the Household", () => {
    expect(checkMayLeave(alexAndSam.members, { memberId: alexId, identity: alexIdentity })).toEqual(err("last-linked-member"));
  });
});

describe("leaving", () => {
  it("names the asker's own Member, with each Member's latest Reveal", () => {
    expect(leaving({ household: alexAndSamLinked, identity: samIdentity, reveals })).toEqual({
      householdId: alexAndSamLinked.id,
      memberId: samId,
      identity: samIdentity,
      reveals,
    });
  });
});

describe("afterLeftOrRefused", () => {
  it("tells someone no longer linked that they have no Household, and passes every other outcome on", () => {
    expect(afterLeftOrRefused(err("not-linked"))).toEqual(err("household-not-set-up"));
    expect(afterLeftOrRefused(err("last-linked-member"))).toEqual(err("last-linked-member"));
    expect(afterLeftOrRefused(ok(undefined))).toEqual(ok(undefined));
  });
});

describe("afterLinkedWhileDeleting", () => {
  it("keeps the deletion's outcome once they've left, and otherwise says the Household changed", () => {
    expect(afterLinkedWhileDeleting(ok(undefined), ok(undefined))).toEqual(ok(undefined));
    expect(afterLinkedWhileDeleting(ok(undefined), err("household-not-set-up"))).toEqual(err("household-not-set-up"));
    for (const refusal of ["household-not-set-up", "last-linked-member"] as const) {
      expect(afterLinkedWhileDeleting(err(refusal), ok(undefined))).toEqual(err("household-changed"));
    }
  });
});
