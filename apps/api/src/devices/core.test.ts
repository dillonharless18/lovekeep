import { DeviceToken } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, samId } from "../testing/households";
import { deviceTokensExport } from "./core";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;

const alexsPhone = DeviceToken.parse("ExponentPushToken[alexs-phone]");
const alexsTablet = DeviceToken.parse("ExponentPushToken[alexs-tablet]");
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");

describe("deviceTokensExport", () => {
  const devices = [
    { token: alexsPhone, memberId: alexId, registeredAt: new Date("2026-11-21T12:00:00.000Z") },
    { token: samsPhone, memberId: samId, registeredAt: new Date("2026-11-21T12:05:00.000Z") },
    { token: alexsTablet, memberId: alexId, registeredAt: new Date("2026-11-21T12:10:00.000Z") },
  ];

  it("exports when the asking Member's own devices registered, newest first, and no one else's, without their tokens", () => {
    expect(deviceTokensExport(devices, alexAndSam, alex)).toEqual([
      { registeredAt: "2026-11-21T12:10:00.000Z" },
      { registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);
  });

  it("exports nothing for an identity no Member is linked to", () => {
    expect(deviceTokensExport(devices, alexAndSam, sam)).toEqual([]);
  });
});
