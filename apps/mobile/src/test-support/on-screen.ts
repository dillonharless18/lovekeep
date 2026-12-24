import { act, fireEvent, screen } from "@testing-library/react-native";

export const press = async (name: string) => fireEvent.press(await screen.findByRole("button", { name }));

export const secondsPass = (count: number) =>
  act(async () => {
    jest.advanceTimersByTime(count * 1000);
  });
