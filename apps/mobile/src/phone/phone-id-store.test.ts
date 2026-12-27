import { ok, PhoneId } from "@lovekeep/shared";
import type * as InMemorySecureStore from "../test-support/in-memory-secure-store";
import { makeFakePhoneIdStore } from "./fake-phone-id-store";
import { describePhoneIdStore } from "./phone-id-store.shared-suite";
import { securePhoneIdStore } from "./secure-phone-id-store";

// Module mock: expo-secure-store is native and can't run under Jest. The
// stand-in keeps state, and the tests assert on that state.
jest.mock("expo-secure-store", () => jest.requireActual("../test-support/in-memory-secure-store").secureStore);

const { standIn } = jest.requireActual<typeof InMemorySecureStore>("../test-support/in-memory-secure-store");

const phoneId = PhoneId.parse("a1000000-0000-4000-8000-000000000001");

beforeEach(() => {
  standIn.reset();
});

describePhoneIdStore("fake", () => {
  const store = makeFakePhoneIdStore();
  return { store, becomeUnavailable: () => store.refuse("everything") };
});
describePhoneIdStore("expo-secure-store over an in-memory stand-in", () => ({
  store: securePhoneIdStore,
  becomeUnavailable: standIn.lock,
}));

describe("securePhoneIdStore", () => {
  it("leaves the id behind when a backup is restored on a new phone", async () => {
    await securePhoneIdStore.save(phoneId);

    standIn.restoreOnANewPhone();

    expect(await securePhoneIdStore.load()).toEqual(ok(undefined));
  });

  it("holds none when what's stored isn't an id", async () => {
    await securePhoneIdStore.save(phoneId);
    standIn.corrupt();

    expect(await securePhoneIdStore.load()).toEqual(ok(undefined));
  });
});
