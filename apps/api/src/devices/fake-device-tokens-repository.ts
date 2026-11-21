import { err, ok, type HouseholdId } from "@kin/shared";
import { newestFirst, type AwaitedReceipt, type RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

type HeldDevice = RegisteredDevice & { readonly householdId: HouseholdId };

const deviceOf = ({ token, memberId, registeredAt }: HeldDevice): RegisteredDevice => ({
  token,
  memberId,
  registeredAt,
});

export const makeFakeDeviceTokensRepository = () => {
  let devices: readonly HeldDevice[] = [];
  let receipts: readonly AwaitedReceipt[] = [];
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  const isHeld = (token: AwaitedReceipt["token"]) => devices.some((held) => held.token === token);
  const without = (isGone: (held: HeldDevice) => boolean) => {
    devices = devices.filter((held) => !isGone(held));
    receipts = receipts.filter((receipt) => isHeld(receipt.token));
  };
  const devicesOf = (memberId: HeldDevice["memberId"]) =>
    newestFirst(devices.filter((held) => held.memberId === memberId).map(deviceOf));

  const repository: DeviceTokensRepository = {
    register: async (household, device) => {
      if (!household.members.some((member) => member.id === device.memberId)) {
        throw new Error("A device registers only for a Member of its Household");
      }
      if (householdsGone.has(household.id)) return err("household-gone");
      devices = [...devices.filter((held) => held.token !== device.token), { ...device, householdId: household.id }];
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
    forget: async (tokens) => {
      without((held) => tokens.includes(held.token));
    },
    awaitReceipts: async (awaited) => {
      const isNew = (receipt: AwaitedReceipt) => !receipts.some((each) => each.ticketId === receipt.ticketId);
      receipts = [...receipts, ...awaited.filter((receipt) => isHeld(receipt.token) && isNew(receipt))];
    },
    awaitingReceipts: async (sentBy, limit) =>
      receipts
        .filter((receipt) => receipt.sentAt.getTime() <= sentBy.getTime())
        .toSorted((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
        .slice(0, limit),
    settleReceipts: async (ticketIds) => {
      receipts = receipts.filter((receipt) => !ticketIds.includes(receipt.ticketId));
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
