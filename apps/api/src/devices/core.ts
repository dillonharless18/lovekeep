import type { DeviceToken, JsonValue, MemberId } from "@kin/shared";
import { isLinkedTo, type Household } from "../households/core";
import type { Identity } from "../sessions/core";

export type RegisteredDevice = {
  readonly token: DeviceToken;
  readonly memberId: MemberId;
  readonly registeredAt: Date;
};

export const newestFirst = (devices: readonly RegisteredDevice[]): readonly RegisteredDevice[] =>
  devices.toSorted((a, b) => b.registeredAt.getTime() - a.registeredAt.getTime());

export const memberSignedInAs = (household: Household, identity: Identity): MemberId | undefined =>
  household.members.find((member) => isLinkedTo(member, identity))?.id;

export const deviceTokensExport = (
  devices: readonly RegisteredDevice[],
  household: Household,
  viewer: Identity,
): JsonValue => {
  const viewerId = memberSignedInAs(household, viewer);
  return newestFirst(devices.filter((device) => device.memberId === viewerId)).map((device) => ({
    token: device.token,
    registeredAt: device.registeredAt.toISOString(),
  }));
};
