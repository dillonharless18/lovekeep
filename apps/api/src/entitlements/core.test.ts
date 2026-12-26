import { MeetingId, type MeetingStatus } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { mayProcessNewMeeting } from "./core";

const thisMeeting = { id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), status: "in-progress" as const };
const earlier = (status: MeetingStatus) => ({ id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status });

describe("mayProcessNewMeeting", () => {
  it("lets a Household without a subscription process its first Meeting free", () => {
    expect(mayProcessNewMeeting({ meeting: thisMeeting, householdMeetings: [thisMeeting], subscription: "inactive" })).toBe(
      true,
    );
  });

  it.each(["uploaded", "processing", "summarized"] as const)(
    "refuses a Household without a subscription once an earlier Meeting is %s",
    (status) => {
      expect(
        mayProcessNewMeeting({
          meeting: thisMeeting,
          householdMeetings: [earlier(status), thisMeeting],
          subscription: "inactive",
        }),
      ).toBe(false);
    },
  );

  it.each(["in-progress", "ended", "failed"] as const)("keeps the free Meeting while an earlier Meeting is %s", (status) => {
    expect(
      mayProcessNewMeeting({ meeting: thisMeeting, householdMeetings: [earlier(status), thisMeeting], subscription: "inactive" }),
    ).toBe(true);
  });

  it("lets a subscribed Household process every Meeting", () => {
    expect(
      mayProcessNewMeeting({
        meeting: thisMeeting,
        householdMeetings: [earlier("summarized"), earlier("summarized"), thisMeeting],
        subscription: "active",
      }),
    ).toBe(true);
  });
});
