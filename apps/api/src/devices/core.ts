import type { DeviceToken, MemberId } from "@kin/shared";

export type RegisteredDevice = {
  readonly token: DeviceToken;
  readonly memberId: MemberId;
  readonly registeredAt: Date;
};

export const newestFirst = (devices: readonly RegisteredDevice[]): readonly RegisteredDevice[] =>
  devices.toSorted((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime());
