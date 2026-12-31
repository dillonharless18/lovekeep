import { HouseholdId, err, Language, LoveLanguages, MemberId, ok, TimeZone, type MemberChanges } from "@lovekeep/shared";
import { sql, type Kysely, type Selectable, type Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { isUniqueViolation } from "../postgres/errors";
import { identityFromColumns } from "../postgres/identity";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
import type { Identity } from "../sessions/core";
import { membersIfAtLeastTwo, memberWithId, withLoveLanguages, type Household, type Member } from "./core";
import type { HouseholdsRepository } from "./ports";

const loveLanguagesFromColumns = (row: Selectable<Database["members"]>): LoveLanguages =>
  LoveLanguages.parse([row.first_love_language, row.second_love_language].filter((chosen) => chosen !== null));

const loveLanguageColumns = ([first, second]: LoveLanguages) => ({
  first_love_language: first ?? null,
  second_love_language: second ?? null,
});

export const toMember = (row: Selectable<Database["members"]>): Member =>
  withLoveLanguages(
    {
      id: MemberId.parse(row.id),
      name: row.name,
      ...(row.email === null ? {} : { email: row.email }),
      ...(row.identity_provider === null || row.identity_subject === null
        ? {}
        : { identity: identityFromColumns(row.identity_provider, row.identity_subject) }),
    },
    loveLanguagesFromColumns(row),
  );

const memberColumns = (member: Member) => ({
  name: member.name,
  email: member.email ?? null,
  identity_provider: member.identity?.provider ?? null,
  identity_subject: member.identity?.subject ?? null,
  ...loveLanguageColumns(member.loveLanguages ?? []),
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

export const hasSameLinkInSql = (identity: Identity | undefined) => sql<boolean>`(identity_provider, identity_subject)
  is not distinct from (${identity?.provider ?? null}::text, ${identity?.subject ?? null}::text)`;

const writtenColumns = ({ id, name, email }: MemberChanges, loaded: Household) => {
  const stillLinkedAsLoaded = hasSameLinkInSql(memberWithId(loaded, id)?.identity);
  return {
    ...(name === undefined ? {} : { name }),
    ...(email === undefined ? {} : { email: sql<string | null>`case when ${stillLinkedAsLoaded} then ${email} else email end` }),
  };
};

export const isIdentityTaken = (error: unknown) => isUniqueViolation(error, "members_identity_key");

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

export const storedMember = async (db: Kysely<Database>, memberId: MemberId): Promise<Member | undefined> => {
  const row = await db.selectFrom("members").selectAll().where("id", "=", memberId).executeTakeFirst();
  return row && toMember(row);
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

  updateMembers: async (household, writes) => {
    await db.transaction().execute(async (trx) => {
      for (const write of writes.toSorted((a, b) => a.id.localeCompare(b.id))) {
        const columns = writtenColumns(write, household);
        if (Object.keys(columns).length === 0) continue;
        await trx
          .updateTable("members")
          .set(columns)
          .where("id", "=", write.id)
          .where("household_id", "=", household.id)
          .execute();
      }
    });
  },

  setLoveLanguages: (household, caller, memberId, loveLanguages) =>
    db.transaction().execute(async (trx) => {
      // Waits for a leave under way first: the update's own check wouldn't see one that commits while it runs.
      await lockHouseholdWithoutBlockingForeignKeyChecks(trx, household.id);
      const { numUpdatedRows } = await trx
        .updateTable("members")
        .set(loveLanguageColumns(loveLanguages))
        .where("id", "=", memberId)
        .where("household_id", "=", household.id)
        .where(hasSameLinkInSql(memberWithId(household, memberId)?.identity))
        .where(({ exists, selectFrom }) =>
          exists(selectFrom("members").select("id").where("household_id", "=", household.id).where(hasSameLinkInSql(caller))),
        )
        .executeTakeFirst();
      return numUpdatedRows > 0n ? ok(undefined) : err("household-changed");
    }),

  setTimeZone: async (householdId, timeZone) => {
    await db.updateTable("households").set({ time_zone: timeZone }).where("id", "=", householdId).execute();
  },

  deleteHousehold: async (householdId) => {
    await db.deleteFrom("households").where("id", "=", householdId).execute();
  },
});
