import type { DeviceToken, JsonValue, MemberId } from "@lovekeep/shared";
import type { Household } from "../households/core";
import type { Identity } from "../sessions/core";
import { memberIdOf } from "../households/core";

export type RegisteredDevice = {
  readonly token: DeviceToken;
  readonly memberId: MemberId;
  readonly registeredAt: Date;
};

export type PushedDevice = RegisteredDevice;

export const registrationOf = ({ token, memberId, registeredAt }: RegisteredDevice): RegisteredDevice => ({
  token,
  memberId,
  registeredAt,
});

export type AwaitedReceipt = PushedDevice & { readonly receiptId: string; readonly sentAt: Date };

export const newestFirst = (devices: readonly RegisteredDevice[]): readonly RegisteredDevice[] =>
  devices.toSorted((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime());

export const deviceTokensExport = (
  devices: readonly RegisteredDevice[],
  household: Household,
  viewer: Identity,
): JsonValue => {
  const viewerId = memberIdOf(household, viewer);
  return newestFirst(devices.filter((device) => device.memberId === viewerId)).map((device) => ({
    registeredAt: device.registeredAt.toISOString(),
  }));
};
