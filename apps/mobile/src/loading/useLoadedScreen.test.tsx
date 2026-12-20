import { act, renderHook } from "@testing-library/react-native";
import { useLoadedScreen } from "./useLoadedScreen";

type Held = { readonly answer: Promise<string>; readonly answerWith: (answer: string) => void };

const held = (): Held => {
  let answerWith: (answer: string) => void = () => {};
  const answer = new Promise<string>((resolve) => (answerWith = resolve));
  return { answer, answerWith };
};

const shown = (answer: string) => ({ kind: "shown", answer }) as const;

type Props = { readonly request: () => Promise<string> };
const useShown = ({ request }: Props) => useLoadedScreen(request, shown);

it("shows the answer to the newest request when an older one lands after it", async () => {
  const older = held();
  const { result, rerender } = await renderHook(useShown, {
    initialProps: { request: () => older.answer } as Props,
  });

  await rerender({ request: async () => "newer" });
  await act(async () => older.answerWith("older"));

  expect(result.current.loaded).toEqual(shown("newer"));
});

it("drops an answer that lands once the screen is gone", async () => {
  const late = held();
  let screensMade = 0;
  const { unmount } = await renderHook(() =>
    useLoadedScreen(
      () => late.answer,
      (answer: string) => {
        screensMade += 1;
        return shown(answer);
      },
    ),
  );

  await unmount();
  await act(async () => late.answerWith("late"));

  expect(screensMade).toBe(0);
});

it("tells a caller its request is stale once the request it was made under changes", async () => {
  const { result, rerender } = await renderHook(useShown, {
    initialProps: { request: async () => "first" } as Props,
  });
  const askedUnderFirst = result.current.stillShowing();

  await rerender({ request: async () => "second" });

  expect(askedUnderFirst()).toBe(false);
  expect(result.current.stillShowing()()).toBe(true);
});
