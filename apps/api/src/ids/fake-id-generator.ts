import { HouseholdId, MeetingId, MemberId, TopicId } from "@kin/shared";
import type { IdGenerator } from "./ports";

// Predictable ids from one shared sequence: ...0001, ...0002, and so on.
export const makeFakeIdGenerator = (): IdGenerator => {
  let issued = 0;
  const next = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  return {
    newHouseholdId: () => HouseholdId.parse(next()),
    newMemberId: () => MemberId.parse(next()),
    newTopicId: () => TopicId.parse(next()),
    newMeetingId: () => MeetingId.parse(next()),
  };
};
