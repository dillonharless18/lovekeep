import { act, fireEvent, screen, type within } from "@testing-library/react-native";

export const press = async (name: string) => fireEvent.press(await screen.findByRole("button", { name }));

export const secondsPass = (count: number) =>
  act(async () => {
    jest.advanceTimersByTime(count * 1000);
  });

export const answersIn = (question: ReturnType<typeof within>): readonly string[] =>
  question.getAllByRole("button").map((button) => button.props.accessibilityLabel);

export const aSecondPassesOn = (clock: { readonly advance: (ms: number) => void }) => clock.advance(1000);
