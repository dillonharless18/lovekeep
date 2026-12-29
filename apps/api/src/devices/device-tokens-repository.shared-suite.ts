import { DeviceToken, type MemberId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { tokensOf } from "../testing/device-tokens";
import { alexAndSamLinked as alexAndSam, alexId, jordanAndRiley, jordanId, jordanIdentity, samId } from "../testing/households";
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

      expect(await tokensOf(repository, alexId)).toEqual([alexsTablet, alexsPhone]);
      expect(await tokensOf(repository, samId)).toEqual([samsPhone]);
      expect(await tokensOf(repository, jordanId)).toEqual([jordansPhone]);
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
      expect(await tokensOf(repository, jordanId)).toEqual([]);
    });

    it("refuses a device for a Member no longer linked as the caller loaded them", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1));
      const [alex, sam] = alexAndSam.members;
      const samLinkedAsBefore = { ...alexAndSam, members: [alex, { ...sam, identity: jordanIdentity }] as const };
      const { household: _asStored, ...device } = samsPhoneAt(2);

      expect(await repository.register(samLinkedAsBefore, device)).toEqual({ ok: false, error: "member-link-changed" });
      expect(await repository.register(samLinkedAsBefore, { ...device, token: alexsPhone })).toEqual({ ok: false, error: "member-link-changed" });
      expect(await tokensOf(repository, samId)).toEqual([]);
      expect(await tokensOf(repository, alexId)).toEqual([alexsPhone]);
    });

    it("holds no tokens for a Member who registered none", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1));

      expect(await tokensOf(repository, samId)).toEqual([]);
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

      expect(await tokensOf(repository, alexId)).toEqual([]);
      expect(await tokensOf(repository, jordanId)).toEqual([alexsPhone]);
      expect(await repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await repository.devicesIn(jordanAndRiley.id)).toEqual([
        { token: alexsPhone, memberId: jordanId, registeredAt: registeredAt(5) },
      ]);
    });

    it("keeps only a Member's newest devices, leaving other Members' alone", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2), alexsTabletAt(3));

      await repository.keepNewest(alexId, 1);

      expect(await tokensOf(repository, alexId)).toEqual([alexsTablet]);
      expect(await tokensOf(repository, samId)).toEqual([samsPhone]);
    });

    it("unregisters a Member's own token, and leaves a token alone for anyone else", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));

      await repository.unregister(alexId, alexsPhone);
      await repository.unregister(alexId, samsPhone);
      await repository.unregister(alexId, alexsPhone);

      expect(await tokensOf(repository, alexId)).toEqual([]);
      expect(await tokensOf(repository, samId)).toEqual([samsPhone]);
    });

    it("unregisters all of a Member's devices, again without complaint, and leaves other Members' alone", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), alexsTabletAt(2), samsPhoneAt(3), jordansPhoneAt(4));

      await repository.unregisterAll(alexId);
      await repository.unregisterAll(alexId);

      expect(await tokensOf(repository, alexId)).toEqual([]);
      expect(await tokensOf(repository, samId)).toEqual([samsPhone]);
      expect(await tokensOf(repository, jordanId)).toEqual([jordansPhone]);
    });

    it("deletes a Household's devices, again without complaint, and leaves other Households' alone", async () => {
      const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2), jordansPhoneAt(3));

      await repository.deleteFor(alexAndSam.id);
      await repository.deleteFor(alexAndSam.id);

      expect(await repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await tokensOf(repository, alexId)).toEqual([]);
      expect(await tokensOf(repository, jordanId)).toEqual([jordansPhone]);
    });

    describe("forgetting a Device a push found gone", () => {
      const pushed = (token: DeviceToken, memberId: MemberId, registeredMinute: number) => ({
        token,
        memberId,
        registeredAt: registeredAt(registeredMinute),
      });

      it("forgets a Device still held by the Member it was pushed for, as registered then, and leaves the rest", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(5), alexsTabletAt(1), samsPhoneAt(2), jordansPhoneAt(3));

        await repository.forget([
          pushed(alexsPhone, alexId, 5),
          pushed(jordansPhone, jordanId, 3),
          pushed(tokenFor("never-registered"), alexId, 5),
        ]);
        await repository.forget([]);

        expect(await tokensOf(repository, alexId)).toEqual([alexsTablet]);
        expect(await tokensOf(repository, samId)).toEqual([samsPhone]);
        expect(await tokensOf(repository, jordanId)).toEqual([]);
      });

      it("keeps a Device registered again since the push", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), alexsPhoneAt(10));

        await repository.forget([pushed(alexsPhone, alexId, 1)]);

        expect(await tokensOf(repository, alexId)).toEqual([alexsPhone]);
      });

      it("keeps a Device registered again since the push even when the new registration's time reads earlier", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(5), alexsPhoneAt(4));

        await repository.forget([pushed(alexsPhone, alexId, 5)]);

        expect(await repository.devicesOf(alexId)).toEqual([{ token: alexsPhone, memberId: alexId, registeredAt: registeredAt(4) }]);
      });

      it("keeps a Device that moved to another Member since the push", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), {
          ...jordansPhoneAt(3),
          token: alexsPhone,
        });

        await repository.forget([pushed(alexsPhone, alexId, 1)]);

        expect(await tokensOf(repository, jordanId)).toEqual([alexsPhone]);
      });
    });

    describe("push receipts", () => {
      const receipt = (
        receiptId: string,
        { token, memberId, registeredAt: deviceRegisteredAt }: RegisteredDevice,
        sentMinute: number,
      ) => ({ receiptId, token, memberId, registeredAt: deviceRegisteredAt, sentAt: registeredAt(sentMinute) });
      const byReceiptId = (one: { receiptId: string }, other: { receiptId: string }) =>
        one.receiptId.localeCompare(other.receiptId);
      const alexsPhoneReceipt = receipt("receipt-alex", alexsPhoneAt(1), 10);
      const samsPhoneReceipt = receipt("receipt-sam", samsPhoneAt(2), 20);

      it("awaits receipts for the Devices pushed to, oldest first, up to a time and a limit", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));

        await repository.awaitReceipts([
          samsPhoneReceipt,
          alexsPhoneReceipt,
          receipt("receipt-later", alexsPhoneAt(1), 40),
          receipt("receipt-unknown-device", { ...alexsPhoneAt(1), token: tokenFor("never-registered") }, 10),
        ]);
        await repository.awaitReceipts([]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([alexsPhoneReceipt, samsPhoneReceipt]);
        expect(await repository.awaitingReceipts(registeredAt(30), 1)).toEqual([alexsPhoneReceipt]);
      });

      it("awaits a receipt once, however often it's recorded, and still once its Device registers again", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1));

        await repository.awaitReceipts([alexsPhoneReceipt, alexsPhoneReceipt]);
        await repository.awaitReceipts([alexsPhoneReceipt]);
        await registered(repository, alexsPhoneAt(15));

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([alexsPhoneReceipt]);
      });

      it("stops awaiting settled receipts", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(1), samsPhoneAt(2));
        await repository.awaitReceipts([alexsPhoneReceipt, samsPhoneReceipt]);

        await repository.settleReceipts(["receipt-alex", "receipt-never-sent"]);
        await repository.settleReceipts([]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([samsPhoneReceipt]);
      });

      it("awaits no receipt for a Device registered again, or moved to another Member, since the send", async () => {
        const repository = await registered(await makeRepository(), alexsPhoneAt(12), samsPhoneAt(2), {
          ...jordansPhoneAt(3),
          token: samsPhone,
        });

        await repository.awaitReceipts([alexsPhoneReceipt, samsPhoneReceipt, receipt("receipt-earlier", alexsPhoneAt(13), 20)]);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([]);
      });

      it("stops awaiting receipts for a Device that's gone, or for a Member whose Household is gone, however it went", async () => {
        const subject = await makeSubject([alexAndSam, jordanAndRiley]);
        const repository = await registered(subject.repository, alexsPhoneAt(1), alexsTabletAt(2), samsPhoneAt(3), jordansPhoneAt(4));
        const jordansReceipt = receipt("receipt-jordan", jordansPhoneAt(4), 10);
        const alexsTabletReceipt = receipt("receipt-tablet", alexsTabletAt(2), 10);
        const samsReceipt = receipt("receipt-sam", samsPhoneAt(3), 10);
        await repository.awaitReceipts([alexsPhoneReceipt, alexsTabletReceipt, samsReceipt, jordansReceipt]);
        await registered(repository, { ...jordansPhoneAt(5), token: samsPhone });

        await repository.unregister(alexId, alexsPhone);
        const afterUnregister = await repository.awaitingReceipts(registeredAt(30), 10);
        expect(afterUnregister.toSorted(byReceiptId)).toEqual([jordansReceipt, samsReceipt, alexsTabletReceipt]);
        await repository.forget([{ token: alexsTablet, memberId: alexId, registeredAt: registeredAt(2) }]);
        expect((await repository.awaitingReceipts(registeredAt(30), 10)).toSorted(byReceiptId)).toEqual([jordansReceipt, samsReceipt]);
        await subject.deleteHousehold(alexAndSam);

        expect(await repository.awaitingReceipts(registeredAt(30), 10)).toEqual([jordansReceipt]);
      });
    });

    it("holds nothing for a Household once it's gone, and registers nothing more for it", async () => {
      const subject = await makeSubject([alexAndSam, jordanAndRiley]);
      await registered(subject.repository, alexsPhoneAt(1), jordansPhoneAt(2));

      await subject.deleteHousehold(alexAndSam);
      const { household, ...device } = samsPhoneAt(3);

      expect(await subject.repository.register(household, device)).toEqual({ ok: false, error: "household-gone" });
      expect(await subject.repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await tokensOf(subject.repository, jordanId)).toEqual([jordansPhone]);
    });
  });
};
