import { err, ok, type PhoneId } from "@kin/shared";
import type { PhoneIdStore } from "./ports";

export const makeFakePhoneIdStore = () => {
  let kept: PhoneId | undefined;
  let refusing: "nothing" | "saves" | "everything" = "nothing";
  const store: PhoneIdStore = {
    load: async () => (refusing === "everything" ? err("unavailable") : ok(kept)),
    save: async (phoneId) => {
      if (refusing !== "nothing") return err("unavailable");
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
