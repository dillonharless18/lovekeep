import type { Kysely } from "kysely";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makePostgresHouseholdsRepository } from "../households/postgres-households-repository";
import type { Database } from "../postgres/database";
import type { Identity } from "../sessions/core";
import { makeFreshDatabases } from "../testing/fresh-databases";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { storeHouseholds } from "../testing/postgres-households";
import { meetingScheduleExportSection, meetingScheduleOwnerSubject } from "./household-data-subject";
import { alexAndSamsId, describeMeetingSchedulesRepository } from "./meeting-schedules-repository.shared-suite";
import { describeInviteSendLedger } from "./invite-send-ledger.shared-suite";
import { makePostgresInviteSendLedger } from "./postgres-invite-send-ledger";
import { makePostgresMeetingSchedulesRepository } from "./postgres-meeting-schedules-repository";

const databases = makeFreshDatabases();
let db: Kysely<Database>;

beforeAll(async () => {
  ({ db } = await databases.createMigrated());
});

afterAll(databases.closeAll);

const withHouseholdsOnly = async () => {
  await storeHouseholds(db, [alexAndSam, jordanAndRiley]);
};

describeMeetingSchedulesRepository("Postgres", async () => {
  await withHouseholdsOnly();
  return {
    repository: makePostgresMeetingSchedulesRepository(db),
    deleteHousehold: async (householdId) => {
      await db.deleteFrom("households").where("id", "=", householdId).execute();
    },
  };
});

const hashingKey = "a-hashing-key-for-tests-only-0123";

describeInviteSendLedger("Postgres", async () => {
  await db.deleteFrom("invite_sends").execute();
  return makePostgresInviteSendLedger(db, hashingKey);
});

const reserveOnEmptyLedger = async (identity: Identity) => {
  await db.deleteFrom("invite_sends").execute();
  await makePostgresInviteSendLedger(db, hashingKey).reserve(identity, {
    send: { at: new Date("2026-11-20T12:00:00.000Z"), recipients: 2 },
    since: new Date("2026-11-19T12:00:00.000Z"),
    allows: () => true,
  });
};

// Reads the table directly: what the ledger stores can't be seen through its
// one operation.
it("keeps the invite ledger when the Household goes, and stores no identity in it", async () => {
  await withHouseholdsOnly();
  await reserveOnEmptyLedger({ provider: "apple", subject: "apple-alex" });

  await db.deleteFrom("households").execute();

  const rows = await db.selectFrom("invite_sends").selectAll().execute();
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain("apple-alex");
});

// Reads the table directly: the ledger never gives back the hash it stores.
it.each([
  { provider: "apple", subject: "apple-alex", identityHash: "xzgFA95uRNbUNN0pw3uUmvNCyVdFXT1eOKzP6QumdIY" },
  { provider: "google", subject: "google-sam", identityHash: "6zFIKewQhVeWktUvBD2F6EsbU7rB1u8VcfvWfBnGGo4" },
] as const)("keeps the stored hash of an Identity from $provider the same from one release to the next", async ({ identityHash, ...identity }) => {
  await reserveOnEmptyLedger(identity);

  expect(await db.selectFrom("invite_sends").select("identity_hash").execute()).toEqual([{ identity_hash: identityHash }]);
});

describeHouseholdDataOwner(
  "Meeting Schedule over Postgres",
  async () => {
    await db.deleteFrom("households").execute();
    return meetingScheduleOwnerSubject({
      meetingSchedulesRepository: makePostgresMeetingSchedulesRepository(db),
      householdsRepository: makePostgresHouseholdsRepository(db),
    });
  },
  meetingScheduleExportSection,
);

// Writes the table directly: a row the adapter can't read can only be made
// outside it.
it("deletes a schedule it can no longer read, with nothing to cancel", async () => {
  await withHouseholdsOnly();
  await db
    .insertInto("meeting_schedules")
    .values({
      household_id: alexAndSamsId,
      rule: JSON.stringify({ firstOn: "+010000-01-04" }),
      changes: "[]",
      invite_sequence: 0,
      invite_holders: "[]",
      invite_up_to_date: false,
      invite_time_zone: "America/New_York",
    })
    .execute();
  const repository = makePostgresMeetingSchedulesRepository(db);

  expect(await repository.deleteFor(alexAndSamsId)).toBeUndefined();
  expect(await db.selectFrom("meeting_schedules").selectAll().execute()).toEqual([]);
});

// Writes the table directly, as above. Spy: the log line is the only trace a skipped row leaves.
it("lists no recurrence for a schedule it can't read, and logs only its Household's id", async () => {
  await withHouseholdsOnly();
  await db
    .insertInto("meeting_schedules")
    .values({
      household_id: alexAndSamsId,
      rule: JSON.stringify({ firstOn: "+010000-01-04" }),
      changes: "[]",
      invite_sequence: 0,
      invite_holders: JSON.stringify([{ address: "alex@example.com", name: "Alex" }]),
      invite_up_to_date: false,
      invite_time_zone: "America/New_York",
    })
    .execute();
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const recurrences = await makePostgresMeetingSchedulesRepository(db).recurrences();

  expect(recurrences).toEqual([]);
  expect(logged.mock.calls).toEqual([[`Meeting Schedule unreadable: household ${alexAndSamsId}`]]);
  logged.mockRestore();
});

it("goes when its Household goes, whatever wrote it", async () => {
  await withHouseholdsOnly();
  const repository = makePostgresMeetingSchedulesRepository(db);
  await repository.save({
    householdId: alexAndSamsId,
    recurrence: {
      rule: {
        cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
        time: "19:00",
        firstOn: "2026-11-24",
      },
      changes: [],
    },
    invite: { sequence: 0, holders: [], upToDate: false, timeZone: "America/New_York" },
  });

  await db.deleteFrom("households").where("id", "=", alexAndSamsId).execute();

  expect(await repository.find(alexAndSamsId)).toBeUndefined();
});

// Reads the table directly: only the raw row shows a key the adapter's parse drops.
it("stores the rule without a time zone", async () => {
  await withHouseholdsOnly();
  const repository = makePostgresMeetingSchedulesRepository(db);
  await repository.save({
    householdId: alexAndSamsId,
    recurrence: {
      rule: { cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" }, time: "19:00", firstOn: "2026-11-24" },
      changes: [],
    },
    invite: { sequence: 0, holders: [], upToDate: false, timeZone: "Europe/London" },
  });

  const row = await db
    .selectFrom("meeting_schedules")
    .select("rule")
    .where("household_id", "=", alexAndSamsId)
    .executeTakeFirst();

  expect(row?.rule).not.toHaveProperty("timeZone");
});

// Writes the table directly: the adapter writes no zone into a rule, so only a
// row made outside it holds one, as a row saved by an older build does.
it("reads a rule that still holds a time zone, leaving the zone out", async () => {
  await withHouseholdsOnly();
  const rule = { cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" }, time: "19:00", firstOn: "2026-11-24" };
  await db
    .insertInto("meeting_schedules")
    .values({
      household_id: alexAndSamsId,
      rule: JSON.stringify({ ...rule, timeZone: "America/New_York" }),
      changes: "[]",
      invite_sequence: 0,
      invite_holders: "[]",
      invite_up_to_date: false,
      invite_time_zone: "America/New_York",
    })
    .execute();

  expect(await makePostgresMeetingSchedulesRepository(db).find(alexAndSamsId)).toEqual({
    householdId: alexAndSamsId,
    recurrence: { rule, changes: [] },
    invite: { sequence: 0, holders: [], upToDate: false, timeZone: "America/New_York" },
  });
});
