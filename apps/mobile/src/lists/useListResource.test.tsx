import { ok } from "@lovekeep/shared";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { DepsProvider } from "../deps";
import { makeFakeDeps } from "../fake-deps";
import { SessionProvider } from "../session/SessionProvider";
import { useListResource } from "./useListResource";

const deps = makeFakeDeps();
const mom = { id: "1", title: "Mom" };

const wrapper = ({ children }: { children: ReactNode }) => (
  <DepsProvider deps={deps}>
    <SessionProvider>{children}</SessionProvider>
  </DepsProvider>
);

it("loads once when the caller passes new functions on every render, as a render loop shows only in the count of list calls", async () => {
  let loads = 0;
  const list = async () => {
    loads += 1;
    return ok({ dates: [mom] });
  };
  const { result } = await renderHook(
    () =>
      useListResource({
        list,
        itemsIn: (listed: { readonly dates: readonly (typeof mom)[] }) => listed.dates,
        afterLoadFailed: () => ({ kind: "load-failed" as const }),
        afterCallFailed: () => ({ kind: "load-failed" as const }),
      }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.items).toEqual([mom]));
  expect(loads).toBe(1);
});

it("lists once more, however often it was asked to refresh while a load was under way", async () => {
  let answers = 0;
  let answerFirst = () => {};
  const list = async () => {
    answers += 1;
    const id = String(answers);
    if (answers === 1) await new Promise<void>((answered) => (answerFirst = answered));
    return ok([{ id }]);
  };
  const { result } = await renderHook(
    () =>
      useListResource({
        list,
        itemsIn: (listed: readonly { readonly id: string }[]) => listed,
        afterLoadFailed: () => ({ kind: "load-failed" as const }),
        afterCallFailed: () => ({ kind: "load-failed" as const }),
      }),
    { wrapper },
  );

  await act(async () => {
    const refreshes = [result.current.refresh(), result.current.refresh(), result.current.refresh()];
    answerFirst();
    await Promise.all(refreshes);
  });

  expect(result.current.items).toEqual([{ id: "2" }]);
});
