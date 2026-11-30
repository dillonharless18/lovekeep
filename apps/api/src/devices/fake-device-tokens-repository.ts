import { err, ok, type HouseholdId } from "@kin/shared";
import { isMemberOf } from "../households/core";
import { newestFirst, type AwaitedReceipt, type PushedDevice, type RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

type HeldDevice = RegisteredDevice & { readonly householdId: HouseholdId };
type HeldReceipt = AwaitedReceipt & { readonly householdId: HouseholdId };

const deviceOf = ({ token, memberId, registeredAt }: HeldDevice): RegisteredDevice => ({
  token,
  memberId,
  registeredAt,
});

const receiptOf = ({ receiptId, token, memberId, registeredAt, sentAt }: HeldReceipt): AwaitedReceipt => ({
  receiptId,
  token,
  memberId,
  registeredAt,
  sentAt,
});

export const makeFakeDeviceTokensRepository = () => {
  let devices: readonly HeldDevice[] = [];
  let receipts: readonly HeldReceipt[] = [];
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  const without = (isGone: (held: HeldDevice) => boolean) => {
    devices = devices.filter((held) => !isGone(held));
    receipts = receipts.filter((receipt) => devices.some((held) => held.token === receipt.token));
  };
  const heldAsPushed = (pushed: PushedDevice) => (held: HeldDevice) =>
    pushed.token === held.token &&
    pushed.memberId === held.memberId &&
    held.registeredAt.getTime() === pushed.registeredAt.getTime();
  const devicesOf = (memberId: HeldDevice["memberId"]) =>
    newestFirst(devices.filter((held) => held.memberId === memberId).map(deviceOf));

  const repository: DeviceTokensRepository = {
    register: async (household, device) => {
      if (!isMemberOf(household, device.memberId)) {
        throw new Error("A device registers only for a Member of its Household");
      }
      if (householdsGone.has(household.id)) return err("household-gone");
      devices = devices.filter((held) => held.token !== device.token);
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
    devicesOf: async (memberId) => devicesOf(memberId),
    devicesIn: async (householdId) =>
      newestFirst(devices.filter((held) => held.householdId === householdId).map(deviceOf)),
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
    },
    forget: async (pushed) => {
      without((held) => pushed.some((gone) => heldAsPushed(gone)(held)));
    },
    awaitReceipts: async (awaited) => {
      for (const receipt of awaited) {
        const isNew = !receipts.some((each) => each.receiptId === receipt.receiptId);
        const held = devices.find(heldAsPushed(receipt));
        if (isNew && held) receipts = [...receipts, { ...receipt, householdId: held.householdId }];
      }
    },
    awaitingReceipts: async (sentBy, limit) =>
      receipts
        .filter((receipt) => receipt.sentAt.getTime() <= sentBy.getTime())
        .toSorted((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
        .slice(0, limit)
        .map(receiptOf),
    settleReceipts: async (receiptIds) => {
      receipts = receipts.filter((receipt) => !receiptIds.includes(receipt.receiptId));
    },
  };

  return {
    ...repository,
    householdDeleted: (householdId: HouseholdId) => {
      receipts = receipts.filter((receipt) => receipt.householdId !== householdId);
      householdsGone = new Set([...householdsGone, householdId]);
      without((held) => held.householdId === householdId);
    },
  };
};
