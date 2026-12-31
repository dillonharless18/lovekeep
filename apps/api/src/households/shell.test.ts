import { HouseholdId, MemberId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeIdentityVerifier } from "../sessions/fake-identity-verifier";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTokenGenerator } from "../sessions/fake-token-generator";
import { makeSessions } from "../sessions/shell";
import { householdAccessOnFakes } from "../testing/household-access";
import type { Household } from "./core";
import { makeFakeHouseholdDataOwner } from "./fake-household-data-owner";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { makeFakeTimeZoneFollower } from "./fake-time-zone-follower";
import { alexAndSam, alexAndSamLinked, alexId, alexIdentity, samId, samIdentity } from "../testing/households";
import { makeHouseholds } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const robin = { provider: "apple", subject: "apple-robin" } as const;

const now = new Date("2026-11-01T09:30:00.000Z");

const makeTestLovekeep = (seed: readonly Household[] = []) => {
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
  const calendar = makeFakeTimeZoneFollower("calendar");
  const householdsRepository = makeFakeHouseholdsRepository(seed);
  const households = makeHouseholds({
    householdsRepository,
    ...householdAccessOnFakes(householdsRepository, { sessionsRepository }),
    meetingsRepository: makeFakeMeetingsRepository(),
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(now),
    dataOwners: [notes],
    timeZoneFollowers: [calendar],
  });

  const signIn = async (identity: { readonly subject: string }) => {
    const signedIn = await sessions.signIn({
      provider: "apple",
      identityToken: `${identity.subject}-token`,
    });
    if (!signedIn.ok) throw new Error(signedIn.error);
    return signedIn.value.sessionToken;
  };

  return { households, householdsRepository, sessions, sessionsRepository, notes, calendar, signIn };
};

const setup = {
  yourName: "Alex",
  otherMembers: [{ name: "Sam", email: "sam@example.com" }],
  language: "en",
  timeZone: "America/New_York",
} as const;

const householdId = HouseholdId.parse("00000000-0000-4000-8000-000000000001");
const yourMemberId = MemberId.parse("00000000-0000-4000-8000-000000000002");
const partnerMemberId = MemberId.parse("00000000-0000-4000-8000-000000000003");
const thirdMemberId = MemberId.parse("00000000-0000-4000-8000-000000000004");
const secondHouseholdId = HouseholdId.parse("00000000-0000-4000-8000-000000000004");

const makeTestHouseholds = () => makeTestLovekeep().households;

describe("setUpHousehold", () => {
  it("creates the Household, which the signed-in user can then load", async () => {
    const households = makeTestHouseholds();
    const alexAndSam = {
      id: householdId,
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: yourMemberId, name: "Alex", loveLanguages: [], linked: true, you: true },
        { id: partnerMemberId, name: "Sam", email: "sam@example.com", loveLanguages: [], linked: false, you: false },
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
      { id: yourMemberId, name: "Alex", loveLanguages: [], linked: true, you: true },
      { id: partnerMemberId, name: "Sam", loveLanguages: [], linked: false, you: false },
      { id: thirdMemberId, name: "Robin", loveLanguages: [], linked: false, you: false },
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
      { id: yourMemberId, name: "Alex", loveLanguages: [], linked: true, you: true },
      { id: partnerMemberId, name: "Samuel", loveLanguages: [], linked: false, you: false },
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

  it("changes the Household's time zone, and has every module that follows it follow", async () => {
    const { households, calendar } = makeTestLovekeep();
    await households.setUpHousehold(alex, setup);

    const updated = await households.updateHouseholdFor(alex, { members: [], timeZone: "Europe/London" });

    expect(updated.ok && updated.value.timeZone).toBe("Europe/London");
    const loaded = await households.getHouseholdFor(alex);
    expect(loaded.ok && loaded.value.timeZone).toBe("Europe/London");
    expect(calendar.zoneFollowedFor(householdId)).toBe("Europe/London");
  });

  it("has the modules follow again when the same zone is set after following failed", async () => {
    const { households, calendar } = makeTestLovekeep();
    await households.setUpHousehold(alex, setup);
    calendar.simulateOutage(new Error("calendar down"));
    await expect(households.updateHouseholdFor(alex, { members: [], timeZone: "Europe/London" })).rejects.toThrow();
    calendar.simulateOutage(undefined);

    await households.updateHouseholdFor(alex, { members: [], timeZone: "Europe/London" });

    expect(calendar.zoneFollowedFor(householdId)).toBe("Europe/London");
  });

  it("leaves the modules alone when an edit doesn't set the zone", async () => {
    const { households, calendar } = makeTestLovekeep();
    await households.setUpHousehold(alex, setup);

    await households.updateHouseholdFor(alex, { members: [{ id: partnerMemberId, name: "Samuel" }] });

    expect(calendar.zoneFollowedFor(householdId)).toBeUndefined();
  });
});

describe("setLoveLanguagesFor", () => {
  it("sets the caller's own, which their partner then sees", async () => {
    const { households } = makeTestLovekeep([alexAndSamLinked]);

    const set = await households.setLoveLanguagesFor(samIdentity, samId, ["quality-time", "physical-touch"]);

    expect(set).toEqual(await households.getHouseholdFor(samIdentity));
    const alexSees = await households.getHouseholdFor(alexIdentity);
    expect(alexSees.ok && alexSees.value.members).toMatchObject([
      { name: "Alex", loveLanguages: [] },
      { name: "Sam", loveLanguages: ["quality-time", "physical-touch"] },
    ]);
  });

  it("refuses to set another linked Member's, changing nothing", async () => {
    const { households, householdsRepository } = makeTestLovekeep([alexAndSamLinked]);

    expect(await households.setLoveLanguagesFor(alexIdentity, samId, ["quality-time"])).toEqual({
      ok: false,
      error: "love-languages-owned-by-member",
    });
    expect(householdsRepository.storedHousehold(alexAndSamLinked.id)).toEqual(alexAndSamLinked);
  });

  it("reports household-changed, storing nothing, when the Member joins between the load and the save", async () => {
    const { households, householdsRepository } = makeTestLovekeep([alexAndSam]);
    householdsRepository.simulateChangeAfterNextLoad(() => householdsRepository.linkIdentity(alexAndSam.id, samId, samIdentity));

    expect(await households.setLoveLanguagesFor(alexIdentity, samId, ["quality-time"])).toEqual({ ok: false, error: "household-changed" });
    const samSees = await households.getHouseholdFor(samIdentity);
    expect(samSees.ok && samSees.value.members).toMatchObject([{ loveLanguages: [] }, { you: true, loveLanguages: [] }]);
  });

  it("reports household-not-set-up before setup", async () => {
    expect(await makeTestHouseholds().setLoveLanguagesFor(alex, alexId, ["quality-time"])).toEqual({
      ok: false,
      error: "household-not-set-up",
    });
  });

  it("goes with the leaver when they leave, and stays for the Member who stays", async () => {
    const { households } = makeTestLovekeep([alexAndSamLinked]);
    await households.setLoveLanguagesFor(alexIdentity, alexId, ["acts-of-service"]);
    await households.setLoveLanguagesFor(samIdentity, samId, ["quality-time"]);

    await households.leaveHouseholdFor(samIdentity);

    const kept = await households.getHouseholdFor(alexIdentity);
    expect(kept.ok && kept.value.members).toMatchObject([
      { name: "Alex", loveLanguages: ["acts-of-service"] },
      { name: "Sam", linked: false, loveLanguages: [] },
    ]);
  });
});

const jordanAndRiley = {
  yourName: "Jordan",
  otherMembers: [{ name: "Riley" }],
  language: "en",
  timeZone: "America/New_York",
} as const;

describe("deleteHouseholdFor", () => {
  it("deletes the Household, its Members and every module's data, leaving other Households alone", async () => {
    const { households, notes } = makeTestLovekeep();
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

  it("refuses while another Member is linked, keeping everything and everyone signed in", async () => {
    const alexAndJordan: Household = {
      id: householdId,
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: yourMemberId, name: "Alex", identity: alex },
        { id: partnerMemberId, name: "Jordan", identity: jordan },
      ],
    };
    const { households, householdsRepository, notes, sessions, signIn } = makeTestLovekeep([alexAndJordan]);
    const alexsPhone = await signIn(alex);
    const jordansPhone = await signIn(jordan);
    notes.store(householdId, "Plan a weekend away");

    expect(await households.deleteHouseholdFor(alex)).toEqual({ ok: false, error: "other-member-linked" });

    expect(await householdsRepository.findById(householdId)).toEqual(alexAndJordan);
    expect(notes.holds(householdId)).toEqual(["Plan a weekend away"]);
    expect(await sessions.identityFor(alexsPhone)).toEqual({ ok: true, value: alex });
    expect(await sessions.identityFor(jordansPhone)).toEqual({ ok: true, value: jordan });
  });

  it("leaves the Household in place when a module fails part-way, so deleting again finishes", async () => {
    const { households, notes } = makeTestLovekeep();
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

  it("ends every session of the person deleting, on every device, and no one else's", async () => {
    const { households, sessions, signIn } = makeTestLovekeep();
    const alexsPhone = await signIn(alex);
    const alexsTablet = await signIn(alex);
    const robinsPhone = await signIn(robin);
    await households.setUpHousehold(alex, setup);

    await households.deleteHouseholdFor(alex);

    for (const ended of [alexsPhone, alexsTablet]) {
      expect(await sessions.identityFor(ended)).toEqual({ ok: false, error: "unknown-session" });
    }
    expect(await sessions.identityFor(robinsPhone)).toEqual({ ok: true, value: robin });
  });

  it("keeps the session when the Household itself can't be deleted, so it can retry and finish", async () => {
    const { households, householdsRepository, sessions, notes, signIn } = makeTestLovekeep();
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

  it("ends every one of the caller's sessions on a retry after ending them failed", async () => {
    const { households, sessions, sessionsRepository, signIn } = makeTestLovekeep();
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
    const { households, sessions, signIn } = makeTestLovekeep();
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
    const { households, notes } = makeTestLovekeep();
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
          timeZone: "America/New_York",
          members: [
            { id: yourMemberId, name: "Alex", loveLanguages: [], linked: true },
            { id: partnerMemberId, name: "Sam", email: "sam@example.com", loveLanguages: [], linked: false },
          ],
        },
        sections: { notes: ["Plan a weekend away"] },
      },
    });
  });

  it("gives each module the Member who asked, so a section leaves out what's private to another", async () => {
    const alexAndJordan: Household = {
      id: householdId,
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: yourMemberId, name: "Alex", identity: alex },
        { id: partnerMemberId, name: "Jordan", identity: jordan },
      ],
    };
    const { households, notes } = makeTestLovekeep([alexAndJordan]);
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
