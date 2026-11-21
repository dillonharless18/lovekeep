import type { DeviceToken, JsonValue, MemberId } from "@kin/shared";
import type { Household } from "../households/core";
import type { Identity } from "../sessions/core";
import { memberIdOf } from "../households/core";

export type RegisteredDevice = {
  readonly token: DeviceToken;
  readonly memberId: MemberId;
  readonly registeredAt: Date;
};

export type PushedDevice = {
  readonly token: DeviceToken;
  readonly memberId: MemberId;
  readonly sentAt: Date;
};

export type AwaitedReceipt = PushedDevice & { readonly receiptId: string };

export const newestFirst = (devices: readonly RegisteredDevice[]): readonly RegisteredDevice[] =>
  devices.toSorted((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime());

export const deviceTokensExport = (
  devices: readonly RegisteredDevice[],
  household: Household,
  viewer: Identity,
): JsonValue => {
  const viewerId = memberIdOf(household, viewer);
  return newestFirst(devices.filter((device) => device.memberId === viewerId)).map((device) => ({
    token: device.token,
    registeredAt: device.registeredAt.toISOString(),
  }));
};
