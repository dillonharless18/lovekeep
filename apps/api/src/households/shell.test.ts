import { HouseholdId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTokenGenerator } from "../sessions/fake-token-generator";
import { makeSessions } from "../sessions/shell";
import type { Household } from "./core";
import { makeFakeHouseholdDataOwner } from "./fake-household-data-owner";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeHouseholds } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const robin = { provider: "apple", subject: "apple-robin" } as const;

const now = new Date("2026-11-01T09:30:00.000Z");

// Households wired to the real Sessions module, plus a stand-in "notes" module
// for the data-owning modules still to come. Sign in with "<name>-apple-token".
const makeTestKin = (seed: readonly Household[] = []) => {
  const identityVerifier = makeFakeIdentityVerifier();
  for (const identity of [alex, jordan, robin]) {
    identityVerifier.register(`${identity.subject}-token`, identity);
  }
  const sessionsRepository = makeFakeSessionsRepository();
  const sessions = makeSessions({
    identityVerifier,
    tokenGenerator: makeFakeTokenGenerator(),
    sessionsRepository,
  });
  const notes = makeFakeHouseholdDataOwner("notes");
  const householdsRepository = makeFakeHouseholdsRepository(seed);
  const households = makeHouseholds({
    householdsRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
    // As composition/household-data-owners.ts orders them: the Household's
    // data first, Sessions after the Household.
    dataOwners: { beforeHousehold: [notes], afterHousehold: [sessions.householdData] },
  });

  const signIn = async (identity: { readonly subject: string }) => {
    const signedIn = await sessions.signIn({
      provider: "apple",
      identityToken: `${identity.subject}-token`,
    });
    if (!signedIn.ok) throw new Error(signedIn.error);
    return signedIn.value.sessionToken;
  };

  return { households, householdsRepository, sessions, sessionsRepository, notes, signIn };
};

const setup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
} as const;

// The fake hands out ids in this order: Household, your Member, then each
// other Member.
const householdId = HouseholdId.parse("00000000-0000-4000-8000-000000000001");
const yourMemberId = MemberId.parse("00000000-0000-4000-8000-000000000002");
const partnerMemberId = MemberId.parse("00000000-0000-4000-8000-000000000003");
const thirdMemberId = MemberId.parse("00000000-0000-4000-8000-000000000004");
// The next Household set up in the same test.
const secondHouseholdId = HouseholdId.parse("00000000-0000-4000-8000-000000000004");

const makeTestHouseholds = () => makeTestKin().households;

describe("setUpHousehold", () => {
  it("creates the Household, which the signed-in user can then load", async () => {
    const households = makeTestHouseholds();
    const alexAndSam = {
      id: householdId,
      language: "en",
      members: [
        { id: yourMemberId, name: "Alex", linked: true, you: true },
        { id: partnerMemberId, name: "Sam", email: "sam@example.com", linked: false, you: false },
      ],
    };

    expect(await households.setUpHousehold(alex, setup)).toEqual({
      ok: true,
      value: alexAndSam,
    });
    expect(await households.getHouseholdFor(alex)).toEqual({ ok: true, value: alexAndSam });
  });

  it("creates a Household of three, keeping the Members' order", async () => {
    const households = makeTestHouseholds();

    await households.setUpHousehold(alex, {
      ...setup,
      otherMembers: [{ name: "Sam" }, { name: "Robin" }],
    });

    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Sam", linked: false, you: false },
      { id: thirdMemberId, name: "Robin", linked: false, you: false },
    ]);
  });

  it("refuses a second setup by the same user", async () => {
    const households = makeTestHouseholds();
    await households.setUpHousehold(alex, setup);

    expect(await households.setUpHousehold(alex, setup)).toEqual({
      ok: false,
      error: "household-already-set-up",
    });
  });
});

describe("getHouseholdFor", () => {
  it("reports household-not-set-up before setup", async () => {
    expect(await makeTestHouseholds().getHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});

describe("updateHouseholdFor", () => {
  it("saves the edited names and partner email", async () => {
    const households = makeTestHouseholds();
    await households.setUpHousehold(alex, setup);

    await households.updateHouseholdFor(alex, {
      members: [{ id: partnerMemberId, name: "Samuel", email: null }],
    });

    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.members).toEqual([
      { id: yourMemberId, name: "Alex", linked: true, you: true },
      { id: partnerMemberId, name: "Samuel", linked: false, you: false },
    ]);
  });

  it("refuses to change a Member outside the Household, saving nothing", async () => {
    const households = makeTestHouseholds();
    const created = await households.setUpHousehold(alex, setup);

    expect(
      await households.updateHouseholdFor(alex, {
        members: [
          { id: yourMemberId, name: "Alexandra" },
          { id: thirdMemberId, name: "Robin" },
        ],
      }),
    ).toEqual({ ok: false, error: "member-not-in-household" });
    expect(await households.getHouseholdFor(alex)).toEqual(created);
  });

  it("reports household-not-set-up before setup", async () => {
    expect(
      await makeTestHouseholds().updateHouseholdFor(alex, {
        members: [{ id: yourMemberId, name: "Alexandra" }],
      }),
    ).toEqual({ ok: false, error: "household-not-set-up" });
  });
});

const jordanAndRiley = {
  yourName: "Jordan",
  otherMembers: [{ name: "Riley" }],
  language: "en",
} as const;

describe("deleteHouseholdFor", () => {
  it("deletes the Household, its Members and every module's data, leaving other Households alone", async () => {
    const { households, notes } = makeTestKin();
    await households.setUpHousehold(alex, setup);
    const jordansHousehold = await households.setUpHousehold(jordan, jordanAndRiley);
    notes.store(householdId, "Plan a weekend away");
    notes.store(secondHouseholdId, "Fix the gate");

    expect(await households.deleteHouseholdFor(alex)).toEqual({ ok: true, value: undefined });

    expect(await households.getHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(notes.holds(householdId)).toBeUndefined();
    expect(await households.getHouseholdFor(jordan)).toEqual(jordansHousehold);
    expect(notes.holds(secondHouseholdId)).toEqual(["Fix the gate"]);
  });

  it("ends every session of every linked Member, on every device, and no one else's", async () => {
    // Setup links only its creator, so this Household of two linked Members
    // is seeded.
    const alexAndJordan: Household = {
      id: householdId,
      language: "en",
      members: [
        { id: yourMemberId, name: "Alex", identity: alex },
        { id: partnerMemberId, name: "Jordan", identity: jordan },
      ],
    };
    const { households, sessions, signIn } = makeTestKin([alexAndJordan]);
    const alexsPhone = await signIn(alex);
    const alexsTablet = await signIn(alex);
    const jordansPhone = await signIn(jordan);
    const robinsPhone = await signIn(robin);

    await households.deleteHouseholdFor(alex);

    for (const ended of [alexsPhone, alexsTablet, jordansPhone]) {
      expect(await sessions.identityFor(ended)).toEqual({ ok: false, error: "unknown-session" });
    }
    expect(await sessions.identityFor(robinsPhone)).toEqual({ ok: true, value: robin });
  });

  it("leaves the Household in place when a module fails part-way, so deleting again finishes", async () => {
    const { households, notes } = makeTestKin();
    const created = await households.setUpHousehold(alex, setup);
    notes.store(householdId, "Plan a weekend away");
    notes.simulateOutage(new Error("notes store unreachable"));

    await expect(households.deleteHouseholdFor(alex)).rejects.toThrow("unreachable");
    expect(await households.getHouseholdFor(alex)).toEqual(created);

    notes.simulateOutage(undefined);
    expect(await households.deleteHouseholdFor(alex)).toEqual({ ok: true, value: undefined });
    expect(await households.getHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(notes.holds(householdId)).toBeUndefined();
  });

  // Sessions end last, so a deletion that fails before then leaves the
  // person signed in, and the same session can ask again.
  it("keeps the session when the Household itself can't be deleted, so it can retry and finish", async () => {
    const { households, householdsRepository, sessions, notes, signIn } = makeTestKin();
    const sessionToken = await signIn(alex);
    await households.setUpHousehold(alex, setup);
    notes.store(householdId, "Plan a weekend away");
    householdsRepository.simulateDeleteOutage(new Error("database unreachable"));

    await expect(households.deleteHouseholdFor(alex)).rejects.toThrow("unreachable");
    const stillSignedIn = await sessions.identityFor(sessionToken);
    expect(stillSignedIn).toEqual({ ok: true, value: alex });

    householdsRepository.simulateDeleteOutage(undefined);
    if (!stillSignedIn.ok) throw new Error(stillSignedIn.error);
    expect(await households.deleteHouseholdFor(stillSignedIn.value)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await households.getHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(notes.holds(householdId)).toBeUndefined();
    expect(await sessions.identityFor(sessionToken)).toEqual({
      ok: false,
      error: "unknown-session",
    });
  });

  // The Household is gone by the time sessions end, so a retry can't find
  // it. It still ends the caller's own sessions.
  it("ends every one of the caller's sessions on a retry after ending them failed", async () => {
    const { households, sessions, sessionsRepository, signIn } = makeTestKin();
    const alexsPhone = await signIn(alex);
    const alexsTablet = await signIn(alex);
    await households.setUpHousehold(alex, setup);
    sessionsRepository.simulateOutage(new Error("sessions store unreachable"));
    await expect(households.deleteHouseholdFor(alex)).rejects.toThrow("unreachable");
    sessionsRepository.simulateOutage(undefined);

    const fromTablet = await sessions.identityFor(alexsTablet);
    if (!fromTablet.ok) throw new Error(fromTablet.error);
    expect(await households.deleteHouseholdFor(fromTablet.value)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });

    for (const ended of [alexsPhone, alexsTablet]) {
      expect(await sessions.identityFor(ended)).toEqual({ ok: false, error: "unknown-session" });
    }
  });

  it("reports household-not-set-up before setup, and signs the caller out", async () => {
    const { households, sessions, signIn } = makeTestKin();
    const sessionToken = await signIn(alex);

    expect(await households.deleteHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
    expect(await sessions.identityFor(sessionToken)).toEqual({
      ok: false,
      error: "unknown-session",
    });
  });
});

describe("exportHouseholdFor", () => {
  it("returns the Household, its Members and each module's section, stamped with the time", async () => {
    const { households, notes } = makeTestKin();
    await households.setUpHousehold(alex, setup);
    await households.setUpHousehold(jordan, jordanAndRiley);
    notes.store(householdId, "Plan a weekend away");
    notes.store(secondHouseholdId, "Fix the gate");

    expect(await households.exportHouseholdFor(alex)).toEqual({
      ok: true,
      value: {
        exportedAt: "2026-11-01T09:30:00.000Z",
        household: {
          id: householdId,
          language: "en",
          members: [
            { id: yourMemberId, name: "Alex", linked: true },
            { id: partnerMemberId, name: "Sam", email: "sam@example.com", linked: false },
          ],
        },
        // Sessions keeps nothing the Household would keep, so has no section.
        sections: { notes: ["Plan a weekend away"] },
      },
    });
  });

  it("gives each module the Member who asked, so a section leaves out what's private to another", async () => {
    // Setup links only its creator, so this Household of two linked Members
    // is seeded.
    const alexAndJordan: Household = {
      id: householdId,
      language: "en",
      members: [
        { id: yourMemberId, name: "Alex", identity: alex },
        { id: partnerMemberId, name: "Jordan", identity: jordan },
      ],
    };
    const { households, notes } = makeTestKin([alexAndJordan]);
    notes.store(householdId, "Plan a weekend away");
    notes.store(householdId, "Anniversary surprise", { privateTo: jordan });

    const alexsExport = await households.exportHouseholdFor(alex);
    const jordansExport = await households.exportHouseholdFor(jordan);

    expect(alexsExport.ok && alexsExport.value.sections).toEqual({
      notes: ["Plan a weekend away"],
    });
    expect(jordansExport.ok && jordansExport.value.sections).toEqual({
      notes: ["Plan a weekend away", "Anniversary surprise"],
    });
  });

  it("reports household-not-set-up before setup", async () => {
    expect(await makeTestHouseholds().exportHouseholdFor(alex)).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });
});
