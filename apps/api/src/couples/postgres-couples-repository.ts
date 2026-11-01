import { CoupleId, err, Language, MemberId, ok } from "@kin/shared";
import type { Kysely, Selectable, Transaction } from "kysely";
import type { Database } from "../postgres/database";
import { identityFromColumns } from "../postgres/identity";
import type { Couple, Member } from "./core";
import type { CouplesRepository } from "./ports";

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

const insert = async (trx: Transaction<Database>, couple: Couple) => {
  await trx.insertInto("couples").values({ id: couple.id, language: couple.language }).execute();
  await trx
    .insertInto("members")
    .values(
      couple.members.map((member, position) => ({
        id: member.id,
        couple_id: couple.id,
        position,
        ...memberColumns(member),
      })),
    )
    .execute();
};

// Updates the Couple's rows, inserting any Member that's new.
const upsert = async (trx: Transaction<Database>, couple: Couple) => {
  await trx
    .insertInto("couples")
    .values({ id: couple.id, language: couple.language })
    .onConflict((conflict) =>
      conflict.column("id").doUpdateSet({ language: couple.language }),
    )
    .execute();

  for (const [position, member] of couple.members.entries()) {
    const columns = memberColumns(member);
    await trx
      .insertInto("members")
      .values({ id: member.id, couple_id: couple.id, position, ...columns })
      .onConflict((conflict) => conflict.column("id").doUpdateSet(columns))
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

export const makePostgresCouplesRepository = (
  db: Kysely<Database>,
): CouplesRepository => ({
  findByIdentity: async (identity) => {
    const couple = await db
      .selectFrom("couples")
      .innerJoin("members", "members.couple_id", "couples.id")
      .select(["couples.id", "couples.language"])
      .where("members.identity_provider", "=", identity.provider)
      .where("members.identity_subject", "=", identity.subject)
      .executeTakeFirst();
    if (!couple) return undefined;

    const members = await db
      .selectFrom("members")
      .selectAll()
      .where("couple_id", "=", couple.id)
      .orderBy("position")
      .execute();
    const [first, second] = members;
    if (!first || !second) return undefined;

    return {
      id: CoupleId.parse(couple.id),
      language: Language.parse(couple.language),
      members: [toMember(first), toMember(second)],
    };
  },

  create: async (couple) => {
    try {
      await db.transaction().execute((trx) => insert(trx, couple));
      return ok(undefined);
    } catch (error) {
      if (isIdentityTaken(error)) return err("identity-already-linked");
      throw error;
    }
  },

  save: async (couple) => {
    await db.transaction().execute((trx) => upsert(trx, couple));
  },
});
