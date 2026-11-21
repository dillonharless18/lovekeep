import { DeviceToken, HouseholdId, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { deviceTokensExport, memberSignedInAs } from "./core";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: alex },
    { id: samId, name: "Sam" },
  ],
};

const alexsPhone = DeviceToken.parse("ExponentPushToken[alexs-phone]");
const alexsTablet = DeviceToken.parse("ExponentPushToken[alexs-tablet]");
const samsPhone = DeviceToken.parse("ExponentPushToken[sams-phone]");

describe("memberSignedInAs", () => {
  it("finds the Member linked to the identity, and no one for an unlinked identity", () => {
    expect(memberSignedInAs(alexAndSam, alex)).toBe(alexId);
    expect(memberSignedInAs(alexAndSam, sam)).toBeUndefined();
  });
});

describe("deviceTokensExport", () => {
  const devices = [
    { token: alexsPhone, memberId: alexId, registeredAt: new Date("2026-11-21T12:00:00.000Z") },
    { token: samsPhone, memberId: samId, registeredAt: new Date("2026-11-21T12:05:00.000Z") },
    { token: alexsTablet, memberId: alexId, registeredAt: new Date("2026-11-21T12:10:00.000Z") },
  ];

  it("exports the asking Member's own devices, newest first, and no one else's", () => {
    expect(deviceTokensExport(devices, alexAndSam, alex)).toEqual([
      { token: alexsTablet, registeredAt: "2026-11-21T12:10:00.000Z" },
      { token: alexsPhone, registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);
  });

  it("exports nothing for an identity no Member is linked to", () => {
    expect(deviceTokensExport(devices, alexAndSam, sam)).toEqual([]);
  });
});
