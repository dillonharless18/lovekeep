import { HouseholdId, MemberId } from "@lovekeep/shared";
import type { Household, Member } from "../households/core";
import type { Identity } from "../sessions/core";

export type LinkedMember = Member & { readonly identity: Identity };

export const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
export const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
export const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");
export const rileyId = MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b");

export const alexIdentity: Identity = { provider: "apple", subject: "apple-alex" };
export const jordanIdentity: Identity = { provider: "apple", subject: "apple-jordan" };

export const samIdentity: Identity = { provider: "google", subject: "google-sam" };

export const jordanMember: LinkedMember = { id: jordanId, name: "Jordan", identity: jordanIdentity };

export const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: alexId, name: "Alex", identity: alexIdentity },
    { id: samId, name: "Sam" },
  ],
};

export const alexAndSamLinked: Household = {
  ...alexAndSam,
  members: [
    { id: alexId, name: "Alex", email: "alex@example.com", identity: alexIdentity },
    { id: samId, name: "Sam", email: "sam@example.com", identity: samIdentity },
  ],
};

export const robinId = MemberId.parse("7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f");
export const alexSamAndRobin: Household = {
  ...alexAndSam,
  members: [...alexAndSam.members, { id: robinId, name: "Robin" }],
};

export const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  timeZone: "America/New_York",
  members: [jordanMember, { id: rileyId, name: "Riley" }],
};
