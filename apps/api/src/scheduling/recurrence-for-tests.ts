import { setRecurrence, type MeetingRecurrence, type MeetingScheduleSetting, type TimeZone } from "@lovekeep/shared";

export type SettingInZone = MeetingScheduleSetting & { readonly timeZone: TimeZone };

export const recurrenceOf = ({ timeZone, ...setting }: SettingInZone, now: Date): MeetingRecurrence => {
  const result = setRecurrence({ existing: undefined, setting, timeZone, now });
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
