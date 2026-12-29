import { DeviceToken, err, MemberId, ok } from "@lovekeep/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import { hasSameLink, isMemberOf, memberWithId } from "../households/core";
import { storedMember } from "../households/postgres-households-repository";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import { lockHouseholdWithoutBlockingForeignKeyChecks } from "../postgres/locks";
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
    return db.transaction().execute(async (trx) => {
      if ((await lockHouseholdWithoutBlockingForeignKeyChecks(trx, household.id)).length === 0) return err("household-gone");
      const stored = await storedMember(trx, device.memberId);
      if (!hasSameLink(stored, memberWithId(household, device.memberId)?.identity)) return err("member-link-changed");
      await trx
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
    });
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

  unregisterAll: async (memberId) => {
    await db
      .with("registered", (cte) =>
        cte.selectFrom("device_tokens").select("token").where("member_id", "=", memberId).orderBy("token").forUpdate(),
      )
      .deleteFrom("device_tokens")
      .where("token", "in", (eb) => eb.selectFrom("registered").select("registered.token"))
      .execute();
  },

  devicesOf: async (memberId) =>
    (
      await db
        .selectFrom("device_tokens")
        .selectAll()
        .where("member_id", "=", memberId)
        .orderBy("registered_at", "desc")
        .execute()
    ).map(toDevice),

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
    const registeredAts = pushed.map(({ registeredAt }) => registeredAt);
    await sql`
      delete from device_tokens
      using unnest(${tokens}::text[], ${memberIds}::uuid[], ${registeredAts}::timestamptz[])
        as gone(token, member_id, registered_at)
      where device_tokens.token = gone.token
        and device_tokens.member_id = gone.member_id
        and device_tokens.registered_at = gone.registered_at
    `.execute(db);
  },

  awaitReceipts: async (receipts) => {
    if (receipts.length === 0) return;
    const receiptIds = receipts.map(({ receiptId }) => receiptId);
    const tokens = receipts.map(({ token }) => token);
    const memberIds = receipts.map(({ memberId }) => memberId);
    const registeredAts = receipts.map(({ registeredAt }) => registeredAt);
    const sentAts = receipts.map(({ sentAt }) => sentAt);
    try {
      await sql`
        insert into push_receipts (receipt_id, token, member_id, registered_at, sent_at)
        select awaited.receipt_id, awaited.token, awaited.member_id, awaited.registered_at, awaited.sent_at
        from unnest(
          ${receiptIds}::text[], ${tokens}::text[], ${memberIds}::uuid[], ${registeredAts}::timestamptz[], ${sentAts}::timestamptz[]
        ) as awaited(receipt_id, token, member_id, registered_at, sent_at)
        where exists (
          select 1 from device_tokens d
          where d.token = awaited.token and d.member_id = awaited.member_id and d.registered_at = awaited.registered_at
        )
        order by awaited.token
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
        registeredAt: row.registered_at,
        sentAt: row.sent_at,
      }),
    ),

  settleReceipts: async (receiptIds) => {
    if (receiptIds.length === 0) return;
    await db.deleteFrom("push_receipts").where("receipt_id", "in", receiptIds).execute();
  },
});
