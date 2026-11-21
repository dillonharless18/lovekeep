import { err, ok, type HouseholdId } from "@kin/shared";
import { newestFirst, type RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

type HeldDevice = RegisteredDevice & { readonly householdId: HouseholdId };

const deviceOf = ({ token, memberId, registeredAt }: HeldDevice): RegisteredDevice => ({
  token,
  memberId,
  registeredAt,
});

export const makeFakeDeviceTokensRepository = () => {
  let devices: readonly HeldDevice[] = [];
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  const without = (isGone: (held: HeldDevice) => boolean) => {
    devices = devices.filter((held) => !isGone(held));
  };
  const devicesOf = (memberId: HeldDevice["memberId"]) =>
    newestFirst(devices.filter((held) => held.memberId === memberId).map(deviceOf));

  const repository: DeviceTokensRepository = {
    register: async (householdId, device) => {
      if (householdsGone.has(householdId)) return err("household-gone");
      without((held) => held.token === device.token);
      devices = [...devices, { ...device, householdId }];
      return ok(undefined);
    },
    keepNewest: async (memberId, count) => {
      const stale = devicesOf(memberId).slice(count);
      without((held) => stale.some((each) => each.token === held.token));
    },
    unregister: async (memberId, token) => {
      without((held) => held.memberId === memberId && held.token === token);
    },
    tokensOf: async (memberId) => devicesOf(memberId).map(({ token }) => token),
    devicesIn: async (householdId) =>
      newestFirst(devices.filter((held) => held.householdId === householdId).map(deviceOf)),
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
    },
  };

  return {
    ...repository,
    householdDeleted: (householdId: HouseholdId) => {
      householdsGone = new Set([...householdsGone, householdId]);
      without((held) => held.householdId === householdId);
    },
  };
};
