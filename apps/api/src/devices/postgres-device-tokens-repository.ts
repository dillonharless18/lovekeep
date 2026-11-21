import { DeviceToken, err, MemberId, ok } from "@kin/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import type { AwaitedReceipt, RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

const toDevice = (row: Selectable<Database["device_tokens"]>): RegisteredDevice => ({
  token: DeviceToken.parse(row.token),
  memberId: MemberId.parse(row.member_id),
  registeredAt: row.registered_at,
});

export const makePostgresDeviceTokensRepository = (db: Kysely<Database>): DeviceTokensRepository => ({
  register: async (household, device) => {
    if (!household.members.some((member) => member.id === device.memberId)) {
      throw new Error("A device registers only for a Member of its Household");
    }
    const row = {
      token: device.token,
      household_id: household.id,
      member_id: device.memberId,
      registered_at: device.registeredAt,
    };
    try {
      await db
        .insertInto("device_tokens")
        .values(row)
        .onConflict((conflict) =>
          conflict.column("token").doUpdateSet({
            household_id: row.household_id,
            member_id: row.member_id,
            registered_at: row.registered_at,
          }),
        )
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
  },

  keepNewest: async (memberId, count) => {
    await db
      .deleteFrom("device_tokens")
      .where("member_id", "=", memberId)
      .where("token", "not in", (newest) =>
        newest
          .selectFrom("device_tokens")
          .select("token")
          .where("member_id", "=", memberId)
          .orderBy("registered_at", "desc")
          .limit(count),
      )
      .execute();
  },

  unregister: async (memberId, token) => {
    await db.deleteFrom("device_tokens").where("member_id", "=", memberId).where("token", "=", token).execute();
  },

  tokensOf: async (memberId) =>
    (
      await db
        .selectFrom("device_tokens")
        .select("token")
        .where("member_id", "=", memberId)
        .orderBy("registered_at", "desc")
        .execute()
    ).map(({ token }) => DeviceToken.parse(token)),

  devicesIn: async (householdId) =>
    (
      await db
        .selectFrom("device_tokens")
        .selectAll()
        .where("household_id", "=", householdId)
        .orderBy("registered_at", "desc")
        .execute()
    ).map(toDevice),

  deleteFor: async (householdId) => {
    await db.deleteFrom("device_tokens").where("household_id", "=", householdId).execute();
  },

  forget: async (tokens) => {
    if (tokens.length === 0) return;
    await db.deleteFrom("device_tokens").where("token", "in", tokens).execute();
  },

  awaitReceipts: async (receipts) => {
    if (receipts.length === 0) return;
    const ticketIds = receipts.map(({ ticketId }) => ticketId);
    const tokens = receipts.map(({ token }) => token);
    const sentAts = receipts.map(({ sentAt }) => sentAt);
    try {
      await sql`
        insert into push_receipts (ticket_id, token, sent_at)
        select awaited.ticket_id, awaited.token, awaited.sent_at
        from unnest(${ticketIds}::text[], ${tokens}::text[], ${sentAts}::timestamptz[])
          as awaited(ticket_id, token, sent_at)
        where exists (select 1 from device_tokens where device_tokens.token = awaited.token)
        on conflict (ticket_id) do nothing
      `.execute(db);
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error;
    }
  },

  awaitingReceipts: async (sentBy, limit) =>
    (
      await db
        .selectFrom("push_receipts")
        .selectAll()
        .where("sent_at", "<=", sentBy)
        .orderBy("sent_at")
        .limit(limit)
        .execute()
    ).map(
      (row): AwaitedReceipt => ({ ticketId: row.ticket_id, token: DeviceToken.parse(row.token), sentAt: row.sent_at }),
    ),

  settleReceipts: async (ticketIds) => {
    if (ticketIds.length === 0) return;
    await db.deleteFrom("push_receipts").where("ticket_id", "in", ticketIds).execute();
  },
});
