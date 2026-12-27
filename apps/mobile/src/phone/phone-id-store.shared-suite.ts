import { ok, PhoneId } from "@lovekeep/shared";
import type { PhoneIdStore } from "./ports";

const phoneId = PhoneId.parse("a1000000-0000-4000-8000-000000000001");

export const describePhoneIdStore = (
  name: string,
  makeStore: () => { readonly store: PhoneIdStore; readonly becomeUnavailable: () => void },
) => {
  describe(`PhoneIdStore: ${name}`, () => {
    it("holds none until one is saved, then hands it back", async () => {
      const { store } = makeStore();
      expect(await store.load()).toEqual(ok(undefined));

      expect(await store.save(phoneId)).toEqual(ok(undefined));

      expect(await store.load()).toEqual(ok(phoneId));
    });

    it("holds none once cleared, however often", async () => {
      const { store } = makeStore();
      await store.save(phoneId);

      expect(await store.clear()).toEqual(ok(undefined));
      expect(await store.clear()).toEqual(ok(undefined));

      expect(await store.load()).toEqual(ok(undefined));
    });

    it("tells an id it can't read from having none", async () => {
      const { store, becomeUnavailable } = makeStore();
      becomeUnavailable();

      expect(await store.load()).toEqual({ ok: false, error: "unavailable" });
      expect(await store.save(phoneId)).toEqual({ ok: false, error: "unavailable" });
      expect(await store.clear()).toEqual({ ok: false, error: "unavailable" });
    });
  });
};
