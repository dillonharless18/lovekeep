import type { MemberId } from "@kin/shared";
import type { PushNotification } from "./core";
import type { PushNotifier } from "./ports";

export const makeFakePushNotifier = () => {
  let inboxes: ReadonlyMap<MemberId, readonly PushNotification[]> = new Map();
  let unreachable: ReadonlySet<MemberId> = new Set();
  let withoutDevices: ReadonlySet<MemberId> = new Set();

  const notifier: PushNotifier = {
    send: async (memberId, notification) => {
      if (withoutDevices.has(memberId)) return "no-devices";
      if (unreachable.has(memberId)) return "not-sent";
      inboxes = new Map([...inboxes, [memberId, [...(inboxes.get(memberId) ?? []), notification]]]);
      return "sent";
    },
  };

  return {
    ...notifier,
    inboxOf: (memberId: MemberId): readonly PushNotification[] => inboxes.get(memberId) ?? [],
    cannotReach: (memberId: MemberId) => {
      unreachable = new Set([...unreachable, memberId]);
    },
    hasNoDevices: (memberId: MemberId) => {
      withoutDevices = new Set([...withoutDevices, memberId]);
    },
  };
};
