import { err, HouseholdId, MemberId, ok } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import { jordanId } from "../testing/households";
import {
  afterHouseholdStoredOrRaced,
  householdDeletionFor,
  isMemberOf,
  linkedMemberOf,
  memberIdOf,
  setLoveLanguages,
  setUpHousehold,
  toHouseholdExport,
  toHouseholdView,
  updateHousehold,
  type Household,
} from "./core";

const alexIdentity: Identity = { provider: "apple", subject: "apple-alex" };
const samIdentity: Identity = { provider: "apple", subject: "apple-sam" };

const householdId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const robinId = MemberId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f");

const alexAndSam: Household = {
  id: householdId,
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: alexId, name: "Alex", identity: alexIdentity },
    { id: samId, name: "Sam", email: "sam@example.com" },
  ],
};

describe("setUpHousehold", () => {
  it("makes the signed-in user the linked first Member and the partner unlinked", () => {
    const result = setUpHousehold({
      existing: undefined,
      ids: { householdId, yourMemberId: alexId, otherMemberIds: [samId] },
      identity: alexIdentity,
      setup: {
        yourName: "Alex",
        otherMembers: [{ name: "Sam", email: "sam@example.com" }],
        language: "en",
        timeZone: "America/New_York",
      },
    });

    expect(result).toEqual({ ok: true, value: alexAndSam });
  });

  it("adds every other Member, unlinked, in the order given", () => {
    const result = setUpHousehold({
      existing: undefined,
      ids: { householdId, yourMemberId: alexId, otherMemberIds: [samId, robinId] },
      identity: alexIdentity,
      setup: {
        yourName: "Alex",
        otherMembers: [{ name: "Sam" }, { name: "Robin", email: "robin@example.com" }],
        language: "en",
        timeZone: "America/New_York",
      },
    });

    expect(result.ok && result.value.members).toEqual([
      { id: alexId, name: "Alex", identity: alexIdentity },
      { id: samId, name: "Sam" },
      { id: robinId, name: "Robin", email: "robin@example.com" },
    ]);
  });

  it("keeps the signed-in user's own email when they give one", () => {
    const result = setUpHousehold({
      existing: undefined,
      ids: { householdId, yourMemberId: alexId, otherMemberIds: [samId] },
      identity: alexIdentity,
      setup: {
        yourName: "Alex",
        yourEmail: "alex@example.com",
        otherMembers: [{ name: "Sam" }],
        language: "en",
        timeZone: "America/New_York",
      },
    });

    expect(result.ok && result.value.members[0]).toEqual({
      id: alexId,
      name: "Alex",
      email: "alex@example.com",
      identity: alexIdentity,
    });
  });

  it("refuses when the signed-in user already has a Household", () => {
    expect(
      setUpHousehold({
        existing: alexAndSam,
        ids: { householdId, yourMemberId: alexId, otherMemberIds: [samId] },
        identity: alexIdentity,
        setup: { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "America/New_York" },
      }),
    ).toEqual({ ok: false, error: "household-already-set-up" });
  });
});

describe("updateHousehold", () => {
  it("renames both Members and changes the partner's email", () => {
    expect(
      updateHousehold(alexAndSam, alexIdentity, {
        members: [
          { id: alexId, name: "Alexandra" },
          { id: samId, name: "Samuel", email: "samuel@example.com" },
        ],
      }),
    ).toEqual(
      ok({
        household: {
          ...alexAndSam,
          members: [
            { id: alexId, name: "Alexandra", identity: alexIdentity },
            { id: samId, name: "Samuel", email: "samuel@example.com" },
          ],
        },
        writes: [
          { id: alexId, name: "Alexandra" },
          { id: samId, name: "Samuel", email: "samuel@example.com" },
        ],
        timeZoneSet: false,
      }),
    );
  });

  it("keeps what isn't changed and removes the partner's email on null", () => {
    expect(
      updateHousehold(alexAndSam, alexIdentity, { members: [{ id: samId, email: null }] }),
    ).toEqual(
      ok({
        household: {
          ...alexAndSam,
          members: [
            { id: alexId, name: "Alex", identity: alexIdentity },
            { id: samId, name: "Sam" },
          ],
        },
        writes: [{ id: samId, email: null }],
        timeZoneSet: false,
      }),
    );
  });

  it("writes only the values that change, leaving out those sent back as they are", () => {
    const updated = updateHousehold(alexAndSam, alexIdentity, {
      members: [
        { id: alexId, name: "Alexandra" },
        { id: samId, name: "Sam", email: "sam@example.com" },
      ],
    });

    expect(updated.ok && updated.value.writes).toEqual([{ id: alexId, name: "Alexandra" }]);
  });

  it("changes any Member of a larger Household, keeping their order", () => {
    const threeOfUs: Household = {
      ...alexAndSam,
      members: [...alexAndSam.members, { id: robinId, name: "Robin" }],
    };

    const updated = updateHousehold(threeOfUs, alexIdentity, {
      members: [{ id: robinId, name: "Robin Jr", email: "robin@example.com" }],
    });

    expect(updated.ok && updated.value.household.members).toEqual([
      { id: alexId, name: "Alex", identity: alexIdentity },
      { id: samId, name: "Sam", email: "sam@example.com" },
      { id: robinId, name: "Robin Jr", email: "robin@example.com" },
    ]);
  });

  it("refuses to change a Member who isn't in the Household", () => {
    expect(
      updateHousehold(alexAndSam, alexIdentity, { members: [{ id: robinId, name: "Robin" }] }),
    ).toEqual({ ok: false, error: "member-not-in-household" });
  });
});

describe("updateHousehold, when the partner is linked too", () => {
  const bothLinked: Household = {
    ...alexAndSam,
    members: [
      { id: alexId, name: "Alex", email: "alex@example.com", identity: alexIdentity },
      { id: samId, name: "Sam", email: "sam@example.com", identity: samIdentity },
    ],
  };

  it.each([
    ["change", "samuel@example.com"],
    ["remove", null],
  ])("refuses to let Alex %s Sam's email, which is Sam's own", (_, email) => {
    expect(
      updateHousehold(bothLinked, alexIdentity, { members: [{ id: samId, email }] }),
    ).toEqual({ ok: false, error: "email-owned-by-member" });
  });

  it("lets each linked Member change their own email", () => {
    const updated = updateHousehold(bothLinked, samIdentity, {
      members: [{ id: samId, email: "samuel@example.com" }],
    });

    expect(updated.ok && updated.value).toEqual({
      household: {
        ...bothLinked,
        members: [
          bothLinked.members[0],
          { id: samId, name: "Sam", email: "samuel@example.com", identity: samIdentity },
        ],
      },
      writes: [{ id: samId, email: "samuel@example.com" }],
      timeZoneSet: false,
    });
  });

  it("accepts another linked Member's email sent back unchanged, as an edit form does", () => {
    const updated = updateHousehold(bothLinked, alexIdentity, {
      members: [{ id: samId, name: "Samuel", email: "sam@example.com" }],
    });

    expect(updated.ok && updated.value.writes).toEqual([{ id: samId, name: "Samuel" }]);
  });
});

describe("updateHousehold's time zone", () => {
  it("changes the Household's zone, writing it", () => {
    expect(updateHousehold(alexAndSam, alexIdentity, { members: [], timeZone: "Europe/London" })).toEqual(
      ok({
        household: { ...alexAndSam, timeZone: "Europe/London" },
        writes: [],
        timeZoneWrite: "Europe/London",
        timeZoneSet: true,
      }),
    );
  });

  it("writes nothing for the zone the Household already has, but still has it followed", () => {
    const updated = updateHousehold(alexAndSam, alexIdentity, { members: [], timeZone: "America/New_York" });

    expect(updated.ok && updated.value).toEqual({ household: alexAndSam, writes: [], timeZoneSet: true });
  });

  it("leaves the zone alone when the edit doesn't name one", () => {
    const updated = updateHousehold(alexAndSam, alexIdentity, { members: [{ id: samId, name: "Samuel" }] });

    expect(updated.ok && updated.value).toMatchObject({ household: { timeZone: "America/New_York" }, timeZoneSet: false });
    expect(updated.ok && updated.value).not.toHaveProperty("timeZoneWrite");
  });
});

describe("setLoveLanguages", () => {
  const [alex, sam] = alexAndSam.members;
  const linkedSam = { ...sam, identity: samIdentity };

  it("sets a linked Member's own, in the order they chose", () => {
    expect(setLoveLanguages(alexAndSam, alexIdentity, alexId, ["quality-time", "acts-of-service"])).toEqual(
      ok({ ...alexAndSam, members: [{ ...alex, loveLanguages: ["quality-time", "acts-of-service"] }, sam] }),
    );
  });

  it("lets a linked Member set an unlinked Member's, as on a shared phone", () => {
    expect(setLoveLanguages(alexAndSam, alexIdentity, samId, ["receiving-gifts"])).toEqual(
      ok({ ...alexAndSam, members: [alex, { ...sam, loveLanguages: ["receiving-gifts"] }] }),
    );
  });

  it("replaces an earlier choice, and an empty one clears it", () => {
    const chosen: Household = { ...alexAndSam, members: [{ ...alex, loveLanguages: ["quality-time", "acts-of-service"] }, sam] };

    expect(setLoveLanguages(chosen, alexIdentity, alexId, ["physical-touch"])).toEqual(
      ok({ ...alexAndSam, members: [{ ...alex, loveLanguages: ["physical-touch"] }, sam] }),
    );
    expect(setLoveLanguages(chosen, alexIdentity, alexId, [])).toEqual(ok(alexAndSam));
  });

  it("refuses to set another linked Member's", () => {
    const bothLinked: Household = { ...alexAndSam, members: [alex, linkedSam] };

    expect(setLoveLanguages(bothLinked, alexIdentity, samId, ["quality-time"])).toEqual(err("love-languages-owned-by-member"));
    expect(setLoveLanguages(bothLinked, alexIdentity, samId, [])).toEqual(err("love-languages-owned-by-member"));
  });

  it("refuses a Member of another Household", () => {
    expect(setLoveLanguages(alexAndSam, alexIdentity, jordanId, ["quality-time"])).toEqual(err("member-not-in-household"));
  });
});

describe("toHouseholdView", () => {
  it("shows every Member's Love languages to whoever looks, and an empty list for none", () => {
    const [alex, sam] = alexAndSam.members;
    const household: Household = {
      ...alexAndSam,
      members: [alex, { ...sam, identity: samIdentity, loveLanguages: ["physical-touch", "quality-time"] }],
    };

    for (const viewer of [alexIdentity, samIdentity]) {
      expect(toHouseholdView(household, viewer).members.map(({ loveLanguages }) => loveLanguages)).toEqual([
        [],
        ["physical-touch", "quality-time"],
      ]);
    }
  });

  it("marks the Member the viewer is linked to as you, wherever they sit", () => {
    const allLinked: Household = {
      id: householdId,
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: alexId, name: "Alex", identity: alexIdentity },
        { id: samId, name: "Sam", identity: samIdentity },
        { id: robinId, name: "Robin", identity: { provider: "apple", subject: "apple-robin" } },
      ],
    };

    expect(toHouseholdView(allLinked, samIdentity).members).toEqual([
      { id: alexId, name: "Alex", loveLanguages: [], linked: true, you: false },
      { id: samId, name: "Sam", loveLanguages: [], linked: true, you: true },
      { id: robinId, name: "Robin", loveLanguages: [], linked: true, you: false },
    ]);
  });

  it("carries the Household's time zone", () => {
    expect(toHouseholdView(alexAndSam, alexIdentity).timeZone).toBe("America/New_York");
  });
});

describe("afterHouseholdStoredOrRaced", () => {
  it("returns the new Household as the creator sees it", () => {
    expect(afterHouseholdStoredOrRaced(ok(undefined), alexAndSam, alexIdentity)).toEqual({
      ok: true,
      value: toHouseholdView(alexAndSam, alexIdentity),
    });
  });

  it("reports the Household already set up when a racing setup linked the identity first", () => {
    expect(
      afterHouseholdStoredOrRaced(err("identity-already-linked"), alexAndSam, alexIdentity),
    ).toEqual({ ok: false, error: "household-already-set-up" });
  });
});

describe("householdDeletionFor", () => {
  const jordanIdentity: Identity = { provider: "apple", subject: "apple-jordan" };

  it("deletes the Household when the caller is its only linked Member", () => {
    expect(householdDeletionFor(alexAndSam, alexIdentity)).toEqual(
      ok({ household: alexAndSam, outcome: ok(undefined) }),
    );
  });

  it("refuses while anyone else is linked", () => {
    const alexAndJordan: Household = {
      ...alexAndSam,
      members: [
        { id: alexId, name: "Alex", identity: alexIdentity },
        { id: samId, name: "Sam" },
        { id: robinId, name: "Jordan", identity: jordanIdentity },
      ],
    };

    expect(householdDeletionFor(alexAndJordan, alexIdentity)).toEqual(err("other-member-linked"));
  });

  it("deletes nothing when there's no Household, and says so", () => {
    expect(householdDeletionFor(undefined, alexIdentity)).toEqual(
      ok({ household: undefined, outcome: err("household-not-set-up") }),
    );
  });
});

describe("toHouseholdExport", () => {
  const exportedAt = new Date("2026-11-01T09:30:00.000Z");

  it("holds the Household, its Members in order, and each module's section under its name", () => {
    const topics = [{ title: "Weekend away" }];
    const schedule = { weekday: "sunday" };

    expect(
      toHouseholdExport({
        household: alexAndSam,
        exportedAt,
        sections: [
          { module: "topics", data: topics },
          { module: "schedule", data: schedule },
        ],
      }),
    ).toEqual({
      exportedAt: "2026-11-01T09:30:00.000Z",
      household: {
        id: householdId,
        language: "en",
        timeZone: "America/New_York",
        members: [
          { id: alexId, name: "Alex", loveLanguages: [], linked: true },
          { id: samId, name: "Sam", email: "sam@example.com", loveLanguages: [], linked: false },
        ],
      },
      sections: { topics, schedule },
    });
  });

  it("holds each Member's Love languages, in order", () => {
    const [alex, sam] = alexAndSam.members;
    const household: Household = { ...alexAndSam, members: [alex, { ...sam, loveLanguages: ["physical-touch", "quality-time"] }] };

    const { members } = toHouseholdExport({ household, exportedAt, sections: [] }).household;

    expect(members.map(({ loveLanguages }) => loveLanguages)).toEqual([[], ["physical-touch", "quality-time"]]);
  });

  it("refuses to build an export when two modules share a section name", () => {
    expect(() =>
      toHouseholdExport({
        household: alexAndSam,
        exportedAt,
        sections: [
          { module: "topics", data: [] },
          { module: "topics", data: [] },
        ],
      }),
    ).toThrow("distinct names");
  });
});

describe("memberIdOf", () => {
  it("finds the Member the signed-in identity is linked to", () => {
    expect(memberIdOf(alexAndSam, alexIdentity)).toBe(alexId);
  });

  it("finds no Member for an identity no Member is linked to", () => {
    expect(memberIdOf(alexAndSam, samIdentity)).toBeUndefined();
  });
});

describe("linkedMemberOf", () => {
  it("finds the Member the signed-in identity is linked to", () => {
    expect(linkedMemberOf(alexAndSam, alexIdentity)).toBe(alexId);
  });

  it("treats a Household without the identity's Member as a bug", () => {
    expect(() => linkedMemberOf(alexAndSam, samIdentity)).toThrow(
      "A Household found by identity has that identity's Member",
    );
  });
});

describe("isMemberOf", () => {
  it("holds for a Member of the Household", () => {
    expect(isMemberOf(alexAndSam, samId)).toBe(true);
  });

  it("doesn't hold for another Household's Member", () => {
    expect(isMemberOf(alexAndSam, jordanId)).toBe(false);
  });
});
