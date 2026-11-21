import { err, ok, type HouseholdId } from "@kin/shared";
import { newestFirst, type PushedDevice, type RegisteredDevice } from "./core";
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
    register: async (household, device) => {
      if (!household.members.some((member) => member.id === device.memberId)) {
        throw new Error("A device registers only for a Member of its Household");
      }
      if (householdsGone.has(household.id)) return err("household-gone");
      without((held) => held.token === device.token);
      devices = [...devices, { ...device, householdId: household.id }];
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
    forget: async (pushed) => {
      const isGone = (held: HeldDevice) => (gone: PushedDevice) =>
        gone.token === held.token &&
        gone.memberId === held.memberId &&
        held.registeredAt.getTime() <= gone.sentAt.getTime();
      without((held) => pushed.some(isGone(held)));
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
