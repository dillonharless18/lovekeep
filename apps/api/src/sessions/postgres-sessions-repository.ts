import type { Kysely, Transaction } from "kysely";
import { createHash } from "node:crypto";
import type { Database } from "../postgres/database";
import { identityFromColumns } from "../postgres/identity";
import type { Identity } from "./core";
import type { SessionsRepository } from "./ports";

// Only a hash is stored, so a copy of the database holds no usable tokens.
// Tokens are long and random, so a fast unsalted hash is enough.
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("base64url");

// Until the transaction ends, no Session it finds can be ended: deleting its row waits for this lock.
export const holdSession = async (trx: Transaction<Database>, token: string, { provider, subject }: Identity) => {
  const held = await trx
    .selectFrom("sessions")
    .select("token_hash")
    .where("token_hash", "=", hashToken(token))
    .where("identity_provider", "=", provider)
    .where("identity_subject", "=", subject)
    .forKeyShare()
    .executeTakeFirst();
  return held !== undefined;
};

export const makePostgresSessionsRepository = (
  db: Kysely<Database>,
): SessionsRepository => ({
  save: async (token, identity) => {
    await db
      .insertInto("sessions")
      .values({
        token_hash: hashToken(token),
        identity_provider: identity.provider,
        identity_subject: identity.subject,
      })
      .execute();
  },

  findIdentity: async (token) => {
    const row = await db
      .selectFrom("sessions")
      .select(["identity_provider", "identity_subject"])
      .where("token_hash", "=", hashToken(token))
      .executeTakeFirst();
    return row ? identityFromColumns(row.identity_provider, row.identity_subject) : undefined;
  },

  keepNewest: async (identity, count) => {
    await db
      .deleteFrom("sessions")
      .where("identity_provider", "=", identity.provider)
      .where("identity_subject", "=", identity.subject)
      .where("token_hash", "not in", (eb) =>
        eb
          .selectFrom("sessions")
          .select("token_hash")
          .where("identity_provider", "=", identity.provider)
          .where("identity_subject", "=", identity.subject)
          .orderBy("created_at", "desc")
          .limit(count),
      )
      .execute();
  },

  endSessionsOf: async (identity) => {
    await db
      .deleteFrom("sessions")
      .where("identity_provider", "=", identity.provider)
      .where("identity_subject", "=", identity.subject)
      .execute();
  },
});
