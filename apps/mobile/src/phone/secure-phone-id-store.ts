import { err, ok, PhoneId } from "@lovekeep/shared";
import * as SecureStore from "expo-secure-store";
import type { PhoneIdStore } from "./ports";

const KEY = "lovekeep.phone-id";

// Kept out of iCloud and device backups, so a restored phone never shares this one's id.
const ON_THIS_PHONE_ONLY = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const securePhoneIdStore: PhoneIdStore = {
  load: async () => {
    try {
      return ok(PhoneId.safeParse(await SecureStore.getItemAsync(KEY)).data);
    } catch {
      return err("unavailable");
    }
  },
  clear: async () => {
    try {
      await SecureStore.deleteItemAsync(KEY);
      return ok(undefined);
    } catch {
      return err("unavailable");
    }
  },
  save: async (phoneId) => {
    try {
      await SecureStore.setItemAsync(KEY, phoneId, ON_THIS_PHONE_ONLY);
      return ok(undefined);
    } catch {
      return err("unavailable");
    }
  },
};
