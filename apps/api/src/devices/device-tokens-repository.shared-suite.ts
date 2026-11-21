import { DeviceToken, HouseholdId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import type { RegisteredDevice } from "./core";
import type { DeviceTokensRepository } from "./ports";

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: { provider: "apple", subject: "apple-alex" } },
    { id: samId, name: "Sam" },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: jordanId, name: "Jordan", identity: { provider: "apple", subject: "apple-jordan" } },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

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
      const result = await repository.register(household.id, device);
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

    it("holds nothing for a Household once it's gone, and registers nothing more for it", async () => {
      const subject = await makeSubject([alexAndSam, jordanAndRiley]);
      await registered(subject.repository, alexsPhoneAt(1), jordansPhoneAt(2));

      await subject.deleteHousehold(alexAndSam);
      const { household, ...device } = samsPhoneAt(3);

      expect(await subject.repository.register(household.id, device)).toEqual({ ok: false, error: "household-gone" });
      expect(await subject.repository.devicesIn(alexAndSam.id)).toEqual([]);
      expect(await subject.repository.tokensOf(jordanId)).toEqual([jordansPhone]);
    });
  });
};
