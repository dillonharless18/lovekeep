import { DeviceToken, err, MemberId, ok } from "@kin/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import { isMemberOf } from "../households/core";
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
    if (!isMemberOf(household, device.memberId)) {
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

  forget: async (pushed) => {
    if (pushed.length === 0) return;
    const tokens = pushed.map(({ token }) => token);
    const memberIds = pushed.map(({ memberId }) => memberId);
    const sentAts = pushed.map(({ sentAt }) => sentAt);
    await sql`
      delete from device_tokens
      using unnest(${tokens}::text[], ${memberIds}::uuid[], ${sentAts}::timestamptz[]) as gone(token, member_id, sent_at)
      where device_tokens.token = gone.token
        and device_tokens.member_id = gone.member_id
        and device_tokens.registered_at <= gone.sent_at
    `.execute(db);
  },

  awaitReceipts: async (receipts) => {
    if (receipts.length === 0) return;
    const receiptIds = receipts.map(({ receiptId }) => receiptId);
    const tokens = receipts.map(({ token }) => token);
    const memberIds = receipts.map(({ memberId }) => memberId);
    const sentAts = receipts.map(({ sentAt }) => sentAt);
    try {
      await sql`
        insert into push_receipts (receipt_id, token, member_id, sent_at)
        select awaited.receipt_id, awaited.token, awaited.member_id, awaited.sent_at
        from unnest(${receiptIds}::text[], ${tokens}::text[], ${memberIds}::uuid[], ${sentAts}::timestamptz[])
          as awaited(receipt_id, token, member_id, sent_at)
        where exists (
          select 1 from device_tokens d
          where d.token = awaited.token and d.member_id = awaited.member_id and d.registered_at <= awaited.sent_at
        )
        on conflict (receipt_id) do nothing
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
      (row): AwaitedReceipt => ({
        receiptId: row.receipt_id,
        token: DeviceToken.parse(row.token),
        memberId: MemberId.parse(row.member_id),
        sentAt: row.sent_at,
      }),
    ),

  settleReceipts: async (receiptIds) => {
    if (receiptIds.length === 0) return;
    await db.deleteFrom("push_receipts").where("receipt_id", "in", receiptIds).execute();
  },
});
