import { DAY_MS, HouseholdId, MemberId, TopicId, type HouseholdView } from "@kin/shared";
import { availableOffline, householdToSave, topicsToSave } from "./core";

const now = new Date("2026-11-24T12:00:00Z");
const yours = MemberId.parse("2ee87a52-0690-49d5-93ab-22c5a7aeaa41");
const partners = MemberId.parse("be009502-a988-4cb2-933a-23466a0a6e17");
const household: HouseholdView = {
  id: HouseholdId.parse("81e39dda-241f-4a35-8d7f-7567650b837b"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: yours, name: "Alex", email: "alex@example.com", you: true, linked: true },
    { id: partners, name: "Sam", email: "sam@example.com", you: false, linked: true },
  ],
};

describe("saved Household privacy", () => {
  it("keeps only topics authored by the viewer and marked shared", () => {
    const topic = { id: TopicId.parse("f18d964c-1e26-4aeb-b5ad-6f44a9f73836"), text: "A walk" };
    const shared = { ...topic, author: yours, private: false };
    expect(topicsToSave(household, { topics: [
      shared,
      { ...topic, author: yours, private: true },
      { ...topic, author: partners, private: false },
    ] })).toEqual({ topics: [shared] });
    expect(householdToSave(household, now)).not.toHaveProperty("members");
  });

  it("opens only a recent snapshot at or before the current clock time", () => {
    const snapshot = householdToSave(household, now);
    expect(availableOffline(snapshot, new Date(now.getTime() + 7 * DAY_MS - 1))).toEqual(snapshot);
    expect(availableOffline(snapshot, new Date(now.getTime() + 7 * DAY_MS))).toBeUndefined();
    expect(availableOffline(snapshot, new Date(now.getTime() - 1))).toBeUndefined();
  });
});
