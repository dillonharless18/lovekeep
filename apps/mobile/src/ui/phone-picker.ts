import type { ReactNode } from "react";

export type PhonePickerRequest = {
  readonly label: string;
  readonly mode: "date" | "time";
  readonly value: Date;
  readonly timeZone: string;
  readonly onPick: (picked: Date) => void;
};

export type PhonePicker = {
  readonly toggle: () => void;
  readonly expanded?: boolean;
  readonly panel?: ReactNode;
};
