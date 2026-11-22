import { DeviceToken, err, MemberId, ok } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import type { RegisteredDevice } from "./core";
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
});
