import { DeviceToken } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { alexAndSam, alexId, jordanAndRiley, jordanId, samId } from "../testing/households";
import type { RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

export type DeviceTokensRepositorySubject = {
  readonly repository: DeviceTokensRepository;
  readonly deleteHousehold: (household: Household) => Promise<void>;
};

const tokenFor = (device: string) => DeviceToken.parse(`ExponentPushToken[${device}]`);
const alexsPhone = tokenFor("alexs-phone");
const alexsTablet = tokenFor("alexs-tablet");
const samsPhone = tokenFor("sams-phone");
const jordansPhone = tokenFor("jordans-phone");

const registeredAt = (minute: number) => new Date(Date.UTC(2026, 10, 21, 12, minute));

export const describeDeviceTokensRepository = (
  name: string,
  makeSubject: (households: readonly Household[]) => Promise<DeviceTokensRepositorySubject>,
) => {
  const makeRepository = async () => (await makeSubject([alexAndSam, jordanAndRiley])).repository;

  const registered = async (
    repository: DeviceTokensRepository,
    ...devices: readonly (RegisteredDevice & { readonly household: Household })[]
  ) => {
    for (const { household, ...device } of devices) {
      const result = await repository.register(household, device);
      if (!result.ok) throw new Error(result.error);
    }
    return repository;
  };

  const alexsPhoneAt = (minute: number) => ({
    household: alexAndSam,
    token: alexsPhone,
    memberId: alexId,
    registeredAt: registeredAt(minute),
  });
  const alexsTabletAt = (minute: number) => ({ ...alexsPhoneAt(minute), token: alexsTablet });
  const samsPhoneAt = (minute: number) => ({ ...alexsPhoneAt(minute), token: samsPhone, memberId: samId });
  const jordansPhoneAt = (minute: number) => ({
    household: jordanAndRiley,
    token: jordansPhone,
    memberId: jordanId,
    registeredAt: registeredAt(minute),
  });

  describe(`DeviceTokensRepository: ${name}`, () => {
    it("holds each Member's device tokens, newest first", async () => {
      const repository = await registered(
        await makeRepository(),
        alexsPhoneAt(1),
        samsPhoneAt(2),
        alexsTabletAt(3),
        jordansPhoneAt(4),
      );

      expect(await repository.tokensOf(alexId)).toEqual([alexsTablet, alexsPhone]);
      expect(await repository.tokensOf(samId)).toEqual([samsPhone]);
      expect(await repository.tokensOf(jordanId)).toEqual([jordansPhone]);
    });

    it("registers a Member's token again as one device, with its new time", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), alexsPhoneAt(4));

      expect(await repository.devicesIn(alexAndSam.id)).toEqual([
        { token: alexsPhone, memberId: alexId, registeredAt: registeredAt(4) },
      ]);
    });

    it("refuses to register a device for someone outside the Household", async () => {
      const repository = await makeRepository();

      await expect(repository.register(alexAndSam, { token: jordansPhone, memberId: jordanId, registeredAt: registeredAt(1) })).rejects.toThrow();
      expect(await repository.tokensOf(jordanId)).toEqual([]);
    });

    it("holds no tokens for a Member who registered none", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1));

      expect(await repository.tokensOf(samId)).toEqual([]);
    });

    it("lists a Household's devices with what they carry, newest first, and only that Household's", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), jordansPhoneAt(2), samsPhoneAt(3));

      expect(await repository.devicesIn(alexAndSam.id)).toEqual([
        { token: samsPhone, memberId: samId, registeredAt: registeredAt(3) },
        { token: alexsPhone, memberId: alexId, registeredAt: registeredAt(1) },
      ]);
    });

    it("moves a token to whoever registers it last, in any Household, with its new time", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), {
        ...jordansPhoneAt(5),
        token: alexsPhone,
      });

      expect(await repository.tokensOf(alexId)).toEqual([]);
      expect(await repository.tokensOf(jordanId)).toEqual([alexsPhone]);
      expect(await repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await repository.devicesIn(jordanAndRiley.id)).toEqual([
        { token: alexsPhone, memberId: jordanId, registeredAt: registeredAt(5) },
      ]);
    });

    it("keeps only a Member's newest devices, leaving other Members' alone", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2), alexsTabletAt(3));

      await repository.keepNewest(alexId, 1);

      expect(await repository.tokensOf(alexId)).toEqual([alexsTablet]);
      expect(await repository.tokensOf(samId)).toEqual([samsPhone]);
    });

    it("unregisters a Member's own token, and leaves a token alone for anyone else", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));

      await repository.unregister(alexId, alexsPhone);
      await repository.unregister(alexId, samsPhone);
      await repository.unregister(alexId, alexsPhone);

      expect(await repository.tokensOf(alexId)).toEqual([]);
      expect(await repository.tokensOf(samId)).toEqual([samsPhone]);
    });

    it("deletes a Household's devices, again without complaint, and leaves other Households' alone", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2), jordansPhoneAt(3));

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await repository.tokensOf(alexId)).toEqual([]);
      expect(await repository.tokensOf(jordanId)).toEqual([jordansPhone]);
    });

    it("forgets tokens wherever they're held, and leaves the rest", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2), jordansPhoneAt(3));

      await repository.forget([alexsPhone, jordansPhone, tokenFor("never-registered")]);
      await repository.forget([]);

      expect(await repository.devicesIn(alexAndSam.id)).toEqual([
        { token: samsPhone, memberId: samId, registeredAt: registeredAt(2) },
      ]);
      expect(await repository.tokensOf(jordanId)).toEqual([]);
    });

    describe("receipts", () => {
      const receipt = (ticketId: string, token: DeviceToken, minute: number) => ({
        ticketId,
        token,
        sentAt: registeredAt(minute),
      });

      it("awaits receipts for the devices it holds, oldest first, up to a time and a limit", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));
        await repository.awaitReceipts([
          receipt("ticket-sam", samsPhone, 20),
          receipt("ticket-alex", alexsPhone, 10),
          receipt("ticket-later", alexsPhone, 40),
          receipt("ticket-unknown-device", tokenFor("never-registered"), 10),
        ]);
        await repository.awaitReceipts([]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([
          receipt("ticket-alex", alexsPhone, 10),
          receipt("ticket-sam", samsPhone, 20),
        ]);
        expect(await repository.awaitingReceipts(registeredAt(30), 1)).toEqual([receipt("ticket-alex", alexsPhone, 10)]);
      });

      it("awaits a ticket once, however often it's recorded", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1));

        await repository.awaitReceipts([receipt("ticket-alex", alexsPhone, 10)]);
        await repository.awaitReceipts([receipt("ticket-alex", alexsPhone, 10)]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([receipt("ticket-alex", alexsPhone, 10)]);
      });

      it("stops awaiting settled receipts", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));
        await repository.awaitReceipts([receipt("ticket-alex", alexsPhone, 10), receipt("ticket-sam", samsPhone, 20)]);

        await repository.settleReceipts(["ticket-alex", "ticket-never-sent"]);
        await repository.settleReceipts([]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([receipt("ticket-sam", samsPhone, 20)]);
      });

      it("keeps awaiting a receipt when its device moves to another Member", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1));
        await repository.awaitReceipts([receipt("ticket-alex", alexsPhone, 10)]);

        await registered(repository, { ...jordansPhoneAt(5), token: alexsPhone });

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([receipt("ticket-alex", alexsPhone, 10)]);
      });

      it("stops awaiting receipts for a device that's gone, however it went", async () => {
        const subject = await makeSubject([alexAndSam, jordanAndRiley]);
        const repository = await registered(subject.repository, alexsPhoneAt(1), alexsTabletAt(2), samsPhoneAt(3), jordansPhoneAt(4));
        await repository.awaitReceipts([
          receipt("ticket-phone", alexsPhone, 10),
          receipt("ticket-tablet", alexsTablet, 10),
          receipt("ticket-sam", samsPhone, 10),
          receipt("ticket-jordan", jordansPhone, 10),
        ]);

        await repository.unregister(alexId, alexsPhone);
        await repository.forget([alexsTablet]);
        await subject.deleteHousehold(alexAndSam);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([
          receipt("ticket-jordan", jordansPhone, 10),
        ]);
      });
    });

    it("holds nothing for a Household once it's gone, and registers nothing more for it", async () => {
      const subject = await makeSubject([alexAndSam, jordanAndRiley]);
      await registered(subject.repository, alexsPhoneAt(1), jordansPhoneAt(2));

      await subject.deleteHousehold(alexAndSam);
      const { household, ...device } = samsPhoneAt(3);

      expect(await subject.repository.register(household, device)).toEqual({ ok: false, error: "household-gone" });
      expect(await subject.repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await subject.repository.tokensOf(jordanId)).toEqual([jordansPhone]);
    });
  });
};
