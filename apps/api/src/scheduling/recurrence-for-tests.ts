import { setRecurrence, type MeetingRecurrence, type MeetingScheduleSetting } from "@kin/shared";

export const recurrenceOf = (setting: MeetingScheduleSetting, now: Date): MeetingRecurrence => {
  const result = setRecurrence({ existing: undefined, setting, now });
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
