import type { DeviceToken, HouseholdId, MemberId, Result } from "@lovekeep/shared";
import type { Household } from "../households/core";
import type { AwaitedReceipt, PushedDevice, RegisteredDevice } from "./core";

export type DeviceTokensRepository = {
  readonly register: (household: Household, device: RegisteredDevice) => Promise<Result<void, "household-gone" | "member-link-changed">>;
  readonly keepNewest: (memberId: MemberId, count: number) => Promise<void>;
  readonly unregister: (memberId: MemberId, token: DeviceToken) => Promise<void>;
  readonly unregisterAll: (memberId: MemberId) => Promise<void>;
  readonly devicesOf: (memberId: MemberId) => Promise<readonly RegisteredDevice[]>;
  readonly devicesIn: (householdId: HouseholdId) => Promise<readonly RegisteredDevice[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
  readonly forget: (pushed: readonly PushedDevice[]) => Promise<void>;
  readonly awaitReceipts: (receipts: readonly AwaitedReceipt[]) => Promise<void>;
  readonly awaitingReceipts: (sentBy: Date, limit: number) => Promise<readonly AwaitedReceipt[]>;
  readonly settleReceipts: (receiptIds: readonly string[]) => Promise<void>;
};
