import { sql, type Kysely } from "kysely";

const assumedClockSkew = sql`interval '5 minutes'`;

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("push_receipts").addColumn("registered_at", "timestamptz").execute();
  await sql`
    update push_receipts
    set registered_at = device_tokens.registered_at
    from device_tokens
    where device_tokens.token = push_receipts.token and device_tokens.member_id = push_receipts.member_id
  `.execute(db);
  await sql`
    delete from push_receipts where registered_at is null or registered_at > sent_at - ${assumedClockSkew}
  `.execute(db);
  await db.schema.alterTable("push_receipts").alterColumn("registered_at", (column) => column.setNotNull()).execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("push_receipts").dropColumn("registered_at").execute();
};
