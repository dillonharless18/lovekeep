import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { offlineHouseholdSchema } from "./core";
import type { OfflineStore } from "./ports";

const KEY = "kin.offline-household-key";
const FILE = "kin-offline-household.v1";
const keyOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const makeExpoOfflineStore = (apiOrigin: string): OfflineStore => {
  let pending = Promise.resolve();

  const run = <T>(operation: () => Promise<T>) => {
    const result = pending.then(operation);
    const safe = result.catch(() => undefined);
    pending = safe.then(() => undefined);
    return safe;
  };

  const associatedData = (sessionToken: string) =>
    new TextEncoder().encode(JSON.stringify([FILE, apiOrigin, sessionToken]));

  return {
    load: (sessionToken) => run(async () => {
      const file = new File(Paths.cache, FILE);
      if (!file.exists) return undefined;
      const encoded = await SecureStore.getItemAsync(KEY, keyOptions);
      if (!encoded) return undefined;
      const key = await AESEncryptionKey.import(encoded, "hex");
      const sealed = AESSealedData.fromCombined(await file.bytes());
      const bytes = await aesDecryptAsync(sealed, key, { additionalData: associatedData(sessionToken) });
      const data = offlineHouseholdSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
      return data.success ? data.data : undefined;
    }),
    save: async (sessionToken, household) => {
      await run(async () => {
        const encoded = await SecureStore.getItemAsync(KEY, keyOptions);
        const key = encoded ? await AESEncryptionKey.import(encoded, "hex") : await AESEncryptionKey.generate();
        if (!encoded) await SecureStore.setItemAsync(KEY, await key.encoded("hex"), keyOptions);
        const bytes = new TextEncoder().encode(JSON.stringify(household));
        const sealed = await aesEncryptAsync(bytes, key, { additionalData: associatedData(sessionToken) });
        const ciphertext = await sealed.combined();
        const file = new File(Paths.cache, FILE);
        file.create({ overwrite: true });
        await file.write(ciphertext);
      });
    },
    clear: async () => {
      await run(async () => {
        try {
          await SecureStore.deleteItemAsync(KEY, keyOptions);
        } finally {
          const file = new File(Paths.cache, FILE);
          if (file.exists) file.delete();
        }
      });
    },
  };
};
