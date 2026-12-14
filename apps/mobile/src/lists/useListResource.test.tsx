import { ok } from "@kin/shared";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { DepsProvider } from "../deps";
import { makeFakeDeps } from "../fake-deps";
import { SessionProvider } from "../session/SessionProvider";
import { useListResource } from "./useListResource";

const deps = makeFakeDeps();

const wrapper = ({ children }: { children: ReactNode }) => (
  <DepsProvider deps={deps}>
    <SessionProvider>{children}</SessionProvider>
  </DepsProvider>
);

it("loads once when the caller passes new functions on every render", async () => {
  // A render loop shows only as repeated loads, so the count of list calls is the behaviour.
  let loads = 0;
  const list = async () => {
    loads += 1;
    return ok({ names: ["Mom"] });
  };
  const { result } = await renderHook(
    () =>
      useListResource({
        list,
        itemsIn: (listed: { readonly names: readonly string[] }) => listed.names,
        afterLoadFailed: () => ({ kind: "load-failed" as const }),
        afterCallFailed: () => ({ kind: "load-failed" as const }),
      }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.items).toEqual(["Mom"]));
  expect(loads).toBe(1);
});
