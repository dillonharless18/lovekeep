import { HouseholdId, err, Language, MemberId, ok } from "@kin/shared";
import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { identityFromColumns } from "../postgres/identity";
import { asMembers, type Household, type Member } from "./core";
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
  await trx.insertInto("households").values({ id: household.id, language: household.language }).execute();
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

// Updates the Household's rows, inserting any Member that's new. A stored
// Member changes only in name, email and position, and only when it belongs
// to this Household: saving never moves a Member, nor links or unlinks one.
const upsert = async (trx: Transaction<Database>, household: Household) => {
  await trx
    .insertInto("households")
    .values({ id: household.id, language: household.language })
    .onConflict((conflict) =>
      conflict.column("id").doUpdateSet({ language: household.language }),
    )
    .execute();

  for (const [position, member] of household.members.entries()) {
    const columns = memberColumns(member);
    await trx
      .insertInto("members")
      .values({ id: member.id, household_id: household.id, position, ...columns })
      .onConflict((conflict) =>
        conflict
          .column("id")
          .doUpdateSet({ name: columns.name, email: columns.email, position })
          .where("members.household_id", "=", household.id),
      )
      .execute();
  }
};

const isIdentityTaken = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === UNIQUE_VIOLATION &&
  "constraint" in error &&
  error.constraint === "members_identity_key";

export const makePostgresHouseholdsRepository = (
  db: Kysely<Database>,
): HouseholdsRepository => ({
  findByIdentity: async (identity) => {
    const household = await db
      .selectFrom("households")
      .innerJoin("members", "members.household_id", "households.id")
      .select(["households.id", "households.language"])
      .where("members.identity_provider", "=", identity.provider)
      .where("members.identity_subject", "=", identity.subject)
      .executeTakeFirst();
    if (!household) return undefined;

    const members = await db
      .selectFrom("members")
      .selectAll()
      .where("household_id", "=", household.id)
      .orderBy("position")
      .execute();
    const householdMembers = asMembers(members.map(toMember));
    if (!householdMembers) return undefined;

    return {
      id: HouseholdId.parse(household.id),
      language: Language.parse(household.language),
      members: householdMembers,
    };
  },

  create: async (household) => {
    try {
      await db.transaction().execute((trx) => insert(trx, household));
      return ok(undefined);
    } catch (error) {
      if (isIdentityTaken(error)) return err("identity-already-linked");
      throw error;
    }
  },

  save: async (household) => {
    await db.transaction().execute((trx) => upsert(trx, household));
  },
});
