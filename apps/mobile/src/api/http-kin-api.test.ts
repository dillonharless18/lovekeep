import { makeHttpKinApi } from "./http-kin-api";

it("ends a stalled Household read so the app can show the saved copy", async () => {
  jest.useFakeTimers();
  // A stand-in stalled connection observes the same abort signal as fetch.
  const fetching = jest.spyOn(globalThis, "fetch").mockImplementation((_url, init) =>
    new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }),
  );
  try {
    const result = makeHttpKinApi("https://kin.example").getHousehold("session-for-test");
    await jest.advanceTimersByTimeAsync(8_000);
    await expect(result).resolves.toEqual({ ok: false, error: "unreachable" });
  } finally {
    fetching.mockRestore();
    jest.useRealTimers();
  }
});
