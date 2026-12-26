const items = new Map<string, string>();
let locked = false;

const unlessLocked = () => {
  if (locked) throw new Error("The Keychain can't be read");
};

export const secureStore = {
  getItemAsync: async (key: string) => {
    unlessLocked();
    return items.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    unlessLocked();
    items.set(key, value);
  },
};

export const standIn = {
  lock: () => {
    locked = true;
  },
  corrupt: () => items.forEach((_, key) => items.set(key, "not json")),
  reset: () => {
    items.clear();
    locked = false;
  },
};
