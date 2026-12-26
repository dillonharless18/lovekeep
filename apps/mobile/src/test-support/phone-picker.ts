import type { LocalTime } from "@lovekeep/shared";
import { fireEvent, screen } from "@testing-library/react-native";

export const pickOnPhone = (field: string, picked: Date) =>
  fireEvent(screen.getByTestId(`${field} picker`), "change", { nativeEvent: { timestamp: picked.getTime() } });

export const pickTimeOnPhone = (field: string, time: LocalTime) =>
  pickOnPhone(field, new Date(`2026-01-01T${time}:00.000Z`));
