import { ok } from "@kin/shared";
import { renderHook, waitFor } from "@testing-library/react-native";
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
