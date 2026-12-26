import { makeFakePhoneIdStore } from "./fake-phone-id-store";
import { makeThisPhone } from "./this-phone";

const uuidsInTurn = () => {
  let made = 0;
  return () => `a${(made += 1)}000000-0000-4000-8000-000000000000`;
};
const FIRST = "a1000000-0000-4000-8000-000000000000";
const SECOND = "a2000000-0000-4000-8000-000000000000";

const phone = () => {
  const store = makeFakePhoneIdStore();
  const randomUuid = uuidsInTurn();
  return { store, launch: () => makeThisPhone(store, randomUuid) };
};

it("makes one id, however many ask at once, and keeps it across launches", async () => {
  const { launch } = phone();
  const thisPhone = launch();

  expect(await Promise.all([thisPhone(), thisPhone()])).toEqual([FIRST, FIRST]);
  expect(await launch()()).toBe(FIRST);
});

it("has no id while the store can't be read, and the one kept once it can", async () => {
  const { store, launch } = phone();
  await launch()();
  store.refuse("everything");
  const thisPhone = launch();

  expect(await thisPhone()).toBeUndefined();
  store.refuse("nothing");
  expect(await thisPhone()).toBe(FIRST);
});

it("gives out no id it couldn't keep, which the next launch wouldn't know", async () => {
  const { store, launch } = phone();
  store.refuse("saves");
  const thisPhone = launch();

  expect(await thisPhone()).toBeUndefined();
  store.refuse("nothing");
  expect(await thisPhone()).toBe(SECOND);
  expect(await launch()()).toBe(SECOND);
});
