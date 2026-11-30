import type { MemberId } from "@kin/shared";
import type { Clock } from "../clock/ports";
import { systemClock } from "../clock/system-clock";
import { PUSH_RECEIPTS_READY_AFTER_MS, type PushNotification } from "./core";
import type { PushNotifier } from "./ports";

export const makeFakePushNotifier = (options: { readonly clock?: Clock } = {}) => {
  const clock = options.clock ?? systemClock;
  let inboxes: ReadonlyMap<MemberId, readonly PushNotification[]> = new Map();
  let unreachable: ReadonlySet<MemberId> = new Set();
  let withoutDevices: ReadonlySet<MemberId> = new Set();
  let uninstalled: ReadonlySet<MemberId> = new Set();
  let unconfirmed: ReadonlyMap<MemberId, Date> = new Map();
  let checksFail = false;
  let sendsGate: Promise<void> = Promise.resolve();
  let checksGate: Promise<void> = Promise.resolve();

  const notifier: PushNotifier = {
    send: async (memberId, notification) => {
      await sendsGate;
      if (withoutDevices.has(memberId)) return "no-devices";
      if (unreachable.has(memberId)) return "not-sent";
      if (uninstalled.has(memberId)) {
        if (!unconfirmed.has(memberId)) unconfirmed = new Map([...unconfirmed, [memberId, clock.now()]]);
        return "sent";
      }
      inboxes = new Map([...inboxes, [memberId, [...(inboxes.get(memberId) ?? []), notification]]]);
      return "sent";
    },
    checkDeliveries: async (stopping) => {
      await checksGate;
      if (stopping?.aborted) return;
      if (checksFail) throw new Error("delivery check failed");
      const readyBy = clock.now().getTime() - PUSH_RECEIPTS_READY_AFTER_MS;
      const gone = [...unconfirmed].filter(([, sentAt]) => sentAt.getTime() <= readyBy).map(([memberId]) => memberId);
      withoutDevices = new Set([...withoutDevices, ...gone]);
      unconfirmed = new Map([...unconfirmed].filter(([memberId]) => !gone.includes(memberId)));
    },
  };

  return {
    ...notifier,
    inboxOf: (memberId: MemberId): readonly PushNotification[] => inboxes.get(memberId) ?? [],
    cannotReach: (memberId: MemberId) => {
      unreachable = new Set([...unreachable, memberId]);
    },
    holdSends: () => {
      let release = () => {};
      sendsGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    holdChecks: () => {
      let release = () => {};
      checksGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
    hasNoDevices: (memberId: MemberId) => {
      withoutDevices = new Set([...withoutDevices, memberId]);
    },
    uninstallsApp: (memberId: MemberId) => {
      uninstalled = new Set([...uninstalled, memberId]);
    },
    failsDeliveryChecks: () => {
      checksFail = true;
    },
  };
};
