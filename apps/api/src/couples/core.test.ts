import { CoupleId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import { afterCoupleCreated, setUpCouple, toCoupleView, updateCouple, type Couple } from "./core";
import { err, ok } from "@kin/shared";

const alexIdentity: Identity = { provider: "apple", subject: "apple-alex" };

const ids = {
  coupleId: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  yourMemberId: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  partnerMemberId: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
};

describe("setUpCouple", () => {
  it("makes the signed-in user the linked first Member and the partner unlinked", () => {
    const result = setUpCouple({
      existing: undefined,
      ids,
      identity: alexIdentity,
      setup: {
        yourName: "Alex",
        partnerName: "Sam",
        partnerEmail: "sam@example.com",
        language: "en",
      },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        id: ids.coupleId,
        language: "en",
        members: [
          { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
          { id: ids.partnerMemberId, name: "Sam", email: "sam@example.com" },
        ],
      },
    });
  });

  it("refuses when the signed-in user already has a Couple", () => {
    const setup = { yourName: "Alex", partnerName: "Sam", language: "en" } as const;
    const first = setUpCouple({ existing: undefined, ids, identity: alexIdentity, setup });
    if (!first.ok) throw new Error("first setup failed");

    expect(
      setUpCouple({ existing: first.value, ids, identity: alexIdentity, setup }),
    ).toEqual({ ok: false, error: "couple-already-set-up" });
  });
});

describe("updateCouple", () => {
  const alexAndSam: Couple = {
    id: ids.coupleId,
    language: "en",
    members: [
      { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
      { id: ids.partnerMemberId, name: "Sam", email: "sam@example.com" },
    ],
  };

  it("renames both Members and changes the partner's email", () => {
    expect(
      updateCouple(alexAndSam, alexIdentity, {
        yourName: "Alexandra",
        partnerName: "Samuel",
        partnerEmail: "samuel@example.com",
      }),
    ).toEqual({
      ...alexAndSam,
      members: [
        { id: ids.yourMemberId, name: "Alexandra", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Samuel", email: "samuel@example.com" },
      ],
    });
  });

  it("keeps what isn't changed and removes the partner's email on null", () => {
    expect(
      updateCouple(alexAndSam, alexIdentity, { partnerEmail: null }),
    ).toEqual({
      ...alexAndSam,
      members: [
        { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Sam" },
      ],
    });
  });
});

describe("toCoupleView", () => {
  it("marks the Member the viewer is linked to as you, wherever they sit", () => {
    const samIdentity: Identity = { provider: "apple", subject: "apple-sam" };
    const bothLinked: Couple = {
      id: ids.coupleId,
      language: "en",
      members: [
        { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
        { id: ids.partnerMemberId, name: "Sam", identity: samIdentity },
      ],
    };

    expect(toCoupleView(bothLinked, samIdentity).members).toEqual([
      { id: ids.yourMemberId, name: "Alex", linked: true, you: false },
      { id: ids.partnerMemberId, name: "Sam", linked: true, you: true },
    ]);
  });
});

describe("afterCoupleCreated", () => {
  const alexAndSam: Couple = {
    id: ids.coupleId,
    language: "en",
    members: [
      { id: ids.yourMemberId, name: "Alex", identity: alexIdentity },
      { id: ids.partnerMemberId, name: "Sam" },
    ],
  };

  it("returns the new Couple as the creator sees it", () => {
    expect(afterCoupleCreated(ok(undefined), alexAndSam, alexIdentity)).toEqual({
      ok: true,
      value: toCoupleView(alexAndSam, alexIdentity),
    });
  });

  it("reports the Couple already set up when a racing setup linked the identity first", () => {
    expect(
      afterCoupleCreated(err("identity-already-linked"), alexAndSam, alexIdentity),
    ).toEqual({ ok: false, error: "couple-already-set-up" });
  });
});
