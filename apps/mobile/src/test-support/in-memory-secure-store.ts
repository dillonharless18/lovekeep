const items = new Map<string, string>();
const onThisPhoneOnly = new Set<string>();
const THIS_DEVICE_ONLY = "this-device-only";
let locked = false;

const unlessLocked = () => {
  if (locked) throw new Error("The Keychain can't be read");
};

export const secureStore = {
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: THIS_DEVICE_ONLY,
  getItemAsync: async (key: string) => {
    unlessLocked();
    return items.get(key) ?? null;
  },
  deleteItemAsync: async (key: string) => {
    unlessLocked();
    items.delete(key);
  },
  setItemAsync: async (key: string, value: string, options?: { readonly keychainAccessible?: string }) => {
    unlessLocked();
    items.set(key, value);
    if (options?.keychainAccessible === THIS_DEVICE_ONLY) onThisPhoneOnly.add(key);
  },
};

export const standIn = {
  lock: () => {
    locked = true;
  },
  corrupt: () => items.forEach((_, key) => items.set(key, "not json")),
  restoreOnANewPhone: () => onThisPhoneOnly.forEach((key) => items.delete(key)),
  reset: () => {
    items.clear();
    onThisPhoneOnly.clear();
    locked = false;
  },
};
