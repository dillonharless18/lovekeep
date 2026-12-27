import { err, ok, type PhoneId } from "@lovekeep/shared";
import type { PhoneIdStore } from "./ports";

export const makeFakePhoneIdStore = () => {
  let kept: PhoneId | undefined;
  let refusing: "nothing" | "loads" | "saves" | "everything" = "nothing";
  const store: PhoneIdStore = {
    load: async () => (refusing === "loads" || refusing === "everything" ? err("unavailable") : ok(kept)),
    clear: async () => {
      if (refusing === "saves" || refusing === "everything") return err("unavailable");
      kept = undefined;
      return ok(undefined);
    },
    save: async (phoneId) => {
      if (refusing === "saves" || refusing === "everything") return err("unavailable");
      kept = phoneId;
      return ok(undefined);
    },
  };
  return {
    ...store,
    refuse: (what: typeof refusing) => {
      refusing = what;
    },
  };
};
