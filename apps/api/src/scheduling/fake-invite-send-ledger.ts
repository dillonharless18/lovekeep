import type { Identity } from "../sessions/core";
import type { InviteSend } from "./core";
import type { InviteSendLedger } from "./ports";

const keyOf = ({ provider, subject }: Identity) => `${provider}:${subject}`;

export const makeFakeInviteSendLedger = (): InviteSendLedger => {
  const sendsBy = new Map<string, readonly InviteSend[]>();
  let lastReservation: Promise<unknown> = Promise.resolve();

  return {
    reserve: (identity, { send, since, allows }) => {
      const reserved = lastReservation.then(async () => {
        const key = keyOf(identity);
        const sendsSince = (sendsBy.get(key) ?? []).filter(({ at }) => at > since);
        // Yields as the adapter's database round trip does, so only the lock keeps reservations apart.
        await Promise.resolve();
        const allowed = allows(sendsSince);
        sendsBy.set(key, allowed ? [...sendsSince, send] : sendsSince);
        return allowed;
      });
      lastReservation = reserved;
      return reserved;
    },
  };
};
