import { DAY_MS } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Identity } from "../sessions/core";
import type { InviteReservation, InviteSend } from "./core";
import type { InviteSendLedger } from "./ports";

const alex: Identity = { provider: "apple", subject: "apple-alex" };
const jordan: Identity = { provider: "apple", subject: "apple-jordan" };

const noon = new Date("2026-11-20T12:00:00.000Z");
const hoursAfterNoon = (hours: number) => new Date(noon.getTime() + (hours * DAY_MS) / 24);

const LIMIT = 20;

const reservationOf = (recipients: number, at: Date, seen?: (sendsSince: readonly InviteSend[]) => void): InviteReservation => ({
  send: { at, recipients },
  since: new Date(at.getTime() - DAY_MS),
  allows: (sendsSince) => {
    seen?.(sendsSince);
    return sendsSince.reduce((total, send) => total + send.recipients, 0) + recipients <= LIMIT;
  },
});

export const describeInviteSendLedger = (name: string, makeLedger: () => Promise<InviteSendLedger>) => {
  describe(`InviteSendLedger: ${name}`, () => {
    it("reserves while the decision allows it, and refuses once it doesn't", async () => {
      const ledger = await makeLedger();

      expect(await ledger.reserve(alex, reservationOf(15, noon))).toBe(true);
      expect(await ledger.reserve(alex, reservationOf(5, hoursAfterNoon(1)))).toBe(true);
      expect(await ledger.reserve(alex, reservationOf(1, hoursAfterNoon(2)))).toBe(false);
    });

    it("shows the decision each send since the window opened, and none refused or older", async () => {
      const ledger = await makeLedger();
      await ledger.reserve(alex, reservationOf(15, noon));
      await ledger.reserve(alex, reservationOf(6, hoursAfterNoon(1)));
      await ledger.reserve(alex, reservationOf(2, hoursAfterNoon(2)));
      let seen: readonly InviteSend[] = [];

      await ledger.reserve(alex, reservationOf(1, hoursAfterNoon(25), (sendsSince) => (seen = sendsSince)));

      expect(seen).toEqual([{ at: hoursAfterNoon(2), recipients: 2 }]);
    });

    it("keeps each identity's sends apart", async () => {
      const ledger = await makeLedger();
      await ledger.reserve(alex, reservationOf(20, noon));

      expect(await ledger.reserve(jordan, reservationOf(20, noon))).toBe(true);
    });

    it("lets exactly one of two reservations made at once through, when only one fits", async () => {
      const ledger = await makeLedger();

      const outcomes = await Promise.all([
        ledger.reserve(alex, reservationOf(15, noon)),
        ledger.reserve(alex, reservationOf(15, noon)),
      ]);

      expect(outcomes.filter(Boolean)).toHaveLength(1);
    });
  });
};
