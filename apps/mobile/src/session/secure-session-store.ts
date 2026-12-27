import * as SecureStore from "expo-secure-store";
import type { SessionStore } from "./ports";

// The Keychain on iOS, so the token is encrypted at rest.
const KEY = "lovekeep.session-token";

export const secureSessionStore: SessionStore = {
  load: async () => (await SecureStore.getItemAsync(KEY)) ?? undefined,
  save: (sessionToken) => SecureStore.setItemAsync(KEY, sessionToken),
  clear: () => SecureStore.deleteItemAsync(KEY),
};
