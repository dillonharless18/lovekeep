import { sql, type Kysely } from "kysely";
import { createHmac } from "node:crypto";
import type { Database } from "../postgres/database";
import type { Identity } from "../sessions/core";
import type { InviteSendLedger } from "./ports";

// The ledger outlives the Household, so it keeps no identity, only a hash.
const hashOf = ({ provider, subject }: Identity, key: string) =>
  createHmac("sha256", key).update(`${provider}\n${subject}`).digest("base64url");

export const makePostgresInviteSendLedger = (db: Kysely<Database>, key: string): InviteSendLedger => ({
  reserve: (identity, { send, since, allows }) =>
    db.transaction().execute(async (trx) => {
      const identityHash = hashOf(identity, key);
      // Held until the transaction ends, so reservations for one identity
      // run one at a time.
      await sql`select pg_advisory_xact_lock(hashtextextended(${identityHash}, 0))`.execute(trx);
      await trx.deleteFrom("invite_sends").where("at", "<=", since).execute();
      const sendsSince = await trx
        .selectFrom("invite_sends")
        .select(["at", "recipients"])
        .where("identity_hash", "=", identityHash)
        .where("at", ">", since)
        .orderBy("at")
        .execute();
      if (!allows(sendsSince)) return false;
      await trx
        .insertInto("invite_sends")
        .values({ identity_hash: identityHash, at: send.at, recipients: send.recipients })
        .execute();
      return true;
    }),
});
