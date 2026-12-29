import { DeviceToken, MAX_DEVICE_TOKENS_PER_MEMBER } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { tokensOf } from "../testing/device-tokens";
import { alexAndSam as aloneAlexAndSam, alexId, jordanAndRiley, jordanId, samId } from "../testing/households";
import { makeFakeDeviceTokensRepository } from "./fake-device-tokens-repository";
import { makeDevices } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const stranger = { provider: "apple", subject: "apple-stranger" } as const;

const [alexMember, samMember] = aloneAlexAndSam.members;
const alexAndSam: Household = { ...aloneAlexAndSam, members: [alexMember, { ...samMember, identity: sam }] };

const tokenFor = (device: string) => DeviceToken.parse(`ExponentPushToken[${device}]`);
const alexsPhone = tokenFor("alexs-phone");
const samsPhone = tokenFor("sams-phone");

const makeTestDevices = () => {
  const householdsRepository = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const deviceTokensRepository = makeFakeDeviceTokensRepository({ householdsRepository });
  const clock = makeFakeClock(new Date("2026-11-21T12:00:00.000Z"));
  const devices = makeDevices({
    households: householdsRepository,
    deviceTokensRepository,
    clock,
  });
  return { devices, deviceTokensRepository, clock };
};

describe("Devices", () => {
  it("registers a device for the signed-in Member, so reminders can reach them there", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();

    expect(await devices.registerDeviceFor(alex, alexsPhone)).toEqual({ ok: true, value: undefined });
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await tokensOf(deviceTokensRepository, alexId)).toEqual([alexsPhone]);
    expect(await tokensOf(deviceTokensRepository, samId)).toEqual([samsPhone]);
  });

  it("registers the same device again without holding it twice", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();

    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(alex, alexsPhone);

    expect(await tokensOf(deviceTokensRepository, alexId)).toEqual([alexsPhone]);
  });

  it("moves a device to whoever signs in on it next, so the last owner's reminders stop reaching it", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);

    await devices.registerDeviceFor(jordan, alexsPhone);

    expect(await tokensOf(deviceTokensRepository, alexId)).toEqual([]);
    expect(await tokensOf(deviceTokensRepository, jordanId)).toEqual([alexsPhone]);
  });

  it(`keeps only a Member's ${MAX_DEVICE_TOKENS_PER_MEMBER} newest devices`, async () => {
    const { devices, deviceTokensRepository, clock } = makeTestDevices();
    const tokens = Array.from({ length: MAX_DEVICE_TOKENS_PER_MEMBER + 1 }, (_, i) => tokenFor(`device-${i}`));
    for (const [minute, token] of tokens.entries()) {
      clock.set(new Date(Date.UTC(2026, 10, 21, 12, minute)));
      await devices.registerDeviceFor(alex, token);
    }

    const kept = await tokensOf(deviceTokensRepository, alexId);

    expect(kept).toHaveLength(MAX_DEVICE_TOKENS_PER_MEMBER);
    expect(kept).not.toContain(tokens[0]);
  });

  it("unregisters the signed-in Member's device, and leaves another Member's alone", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await devices.unregisterDeviceFor(alex, alexsPhone)).toEqual({ ok: true, value: undefined });
    expect(await devices.unregisterDeviceFor(alex, samsPhone)).toEqual({ ok: true, value: undefined });

    expect(await tokensOf(deviceTokensRepository, alexId)).toEqual([]);
    expect(await tokensOf(deviceTokensRepository, samId)).toEqual([samsPhone]);
  });

  it("exports each Member only their own devices, and deletes them all with the Household", async () => {
    const { devices } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await devices.householdData.exportHouseholdData(alexAndSam, alex)).toEqual([
      { registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);
    expect(await devices.householdData.exportHouseholdData(alexAndSam, sam)).toEqual([
      { registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);

    await devices.householdData.deleteHouseholdData(alexAndSam);

    expect(await devices.householdData.exportHouseholdData(alexAndSam, alex)).toEqual([]);
    expect(await devices.householdData.exportHouseholdData(alexAndSam, sam)).toEqual([]);
  });

  it("exports a Member's devices without anything that could register them again", async () => {
    const { devices } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);

    const exported = JSON.stringify(await devices.householdData.exportHouseholdData(alexAndSam, alex));

    expect(exported).not.toContain("alexs-phone");
    expect(exported).not.toContain("ExponentPushToken");
  });

  it("registers and unregisters nothing for someone without a Household", async () => {
    const { devices } = makeTestDevices();

    expect(await devices.registerDeviceFor(stranger, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
    expect(await devices.unregisterDeviceFor(stranger, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
  });

  it("registers nothing for a Household deleted while the device was registering", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    deviceTokensRepository.householdDeleted(alexAndSam.id);

    expect(await devices.registerDeviceFor(alex, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
    expect(await tokensOf(deviceTokensRepository, alexId)).toEqual([]);
  });
});
