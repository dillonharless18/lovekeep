import { PhoneId } from "@lovekeep/shared";
import type { PhoneIdStore, ThisPhone } from "./ports";

export const makeThisPhone = (store: PhoneIdStore, randomUuid: () => string): ThisPhone => {
  let asked: Promise<PhoneId | undefined> | undefined;

  const keptOrMade = async () => {
    const kept = await store.load();
    if (!kept.ok || kept.value) return kept.ok ? kept.value : undefined;
    const made = PhoneId.parse(randomUuid());
    const saved = await store.save(made);
    return saved.ok ? made : undefined;
  };

  return {
    id: async () => {
      asked ??= keptOrMade();
      const phoneId = await asked;
      if (!phoneId) asked = undefined;
      return phoneId;
    },
    forget: async () => {
      await asked;
      await store.clear();
      asked = undefined;
    },
  };
};
