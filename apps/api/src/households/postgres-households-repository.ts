import { HouseholdId, err, Language, MemberId, ok, TimeZone, type MemberChanges } from "@kin/shared";
import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { identityFromColumns } from "../postgres/identity";
import { membersIfAtLeastTwo, type Household, type Member } from "./core";
import type { HouseholdsRepository } from "./ports";

const UNIQUE_VIOLATION = "23505";

const toMember = (row: Selectable<Database["members"]>): Member => ({
  id: MemberId.parse(row.id),
  name: row.name,
  ...(row.email === null ? {} : { email: row.email }),
  ...(row.identity_provider === null || row.identity_subject === null
    ? {}
    : { identity: identityFromColumns(row.identity_provider, row.identity_subject) }),
});

const memberColumns = (member: Member) => ({
  name: member.name,
  email: member.email ?? null,
  identity_provider: member.identity?.provider ?? null,
  identity_subject: member.identity?.subject ?? null,
});

const insert = async (trx: Transaction<Database>, household: Household) => {
  await trx.insertInto("households").values({ id: household.id, language: household.language, time_zone: household.timeZone }).execute();
  await trx
    .insertInto("members")
    .values(
      household.members.map((member, position) => ({
        id: member.id,
        household_id: household.id,
        position,
        ...memberColumns(member),
      })),
    )
    .execute();
};

const writtenColumns = ({ name, email }: MemberChanges) => ({
  ...(name === undefined ? {} : { name }),
  ...(email === undefined ? {} : { email }),
});

const isIdentityTaken = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === UNIQUE_VIOLATION &&
  "constraint" in error &&
  error.constraint === "members_identity_key";

type HouseholdRow = Pick<Selectable<Database["households"]>, "id" | "language" | "time_zone">;

const householdWithMembers = async (db: Kysely<Database>, household: HouseholdRow | undefined) => {
  if (!household) return undefined;

  const members = await db
    .selectFrom("members")
    .selectAll()
    .where("household_id", "=", household.id)
    .orderBy("position")
    .execute();
  const householdMembers = membersIfAtLeastTwo(members.map(toMember));
  if (!householdMembers) return undefined;

  return {
    id: HouseholdId.parse(household.id),
    language: Language.parse(household.language),
    timeZone: TimeZone.parse(household.time_zone),
    members: householdMembers,
  };
};

export const makePostgresHouseholdsRepository = (
  db: Kysely<Database>,
): HouseholdsRepository => ({
  existingHouseholdIds: async (householdIds) => {
    if (householdIds.length === 0) return [];
    const rows = await db.selectFrom("households").select("id").where("id", "in", householdIds).execute();
    return householdIds.filter((householdId) => rows.some(({ id }) => id === householdId));
  },

  findByIdentity: async (identity) =>
    householdWithMembers(
      db,
      await db
        .selectFrom("households")
        .innerJoin("members", "members.household_id", "households.id")
        .select(["households.id", "households.language", "households.time_zone"])
        .where("members.identity_provider", "=", identity.provider)
        .where("members.identity_subject", "=", identity.subject)
        .executeTakeFirst(),
    ),

  findById: async (householdId) =>
    householdWithMembers(
      db,
      await db
        .selectFrom("households")
        .select(["id", "language", "time_zone"])
        .where("id", "=", householdId)
        .executeTakeFirst(),
    ),

  create: async (household) => {
    try {
      await db.transaction().execute((trx) => insert(trx, household));
      return ok(undefined);
    } catch (error) {
      if (isIdentityTaken(error)) return err("identity-already-linked");
      throw error;
    }
  },

  // The household_id check keeps a write from reaching another Household's Member.
  updateMembers: async (householdId, writes) => {
    await db.transaction().execute(async (trx) => {
      for (const write of writes) {
        const columns = writtenColumns(write);
        if (Object.keys(columns).length === 0) continue;
        await trx
          .updateTable("members")
          .set(columns)
          .where("id", "=", write.id)
          .where("household_id", "=", householdId)
          .execute();
      }
    });
  },

  setTimeZone: async (householdId, timeZone) => {
    await db.updateTable("households").set({ time_zone: timeZone }).where("id", "=", householdId).execute();
  },

  // Its Members go with it: members.household_id cascades on delete.
  deleteHousehold: async (householdId) => {
    await db.deleteFrom("households").where("id", "=", householdId).execute();
  },
});
