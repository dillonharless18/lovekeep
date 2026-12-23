import { fireEvent, screen } from "@testing-library/react-native";

export const pickOnPhone = (field: string, picked: Date) =>
  fireEvent(screen.getByTestId(`${field} picker`), "change", { nativeEvent: { timestamp: picked.getTime() } });
