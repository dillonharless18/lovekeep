import { err, ok } from "@lovekeep/shared";
import type { JoinCodeSharer } from "./ports";

export const makeFakeJoinCodeSharer = ({ available = true }: { readonly available?: boolean } = {}) => {
  let messages: readonly string[] = [];
  const sharer: JoinCodeSharer = {
    share: async (message) => {
      if (!available) return err("share-failed");
      messages = [...messages, message];
      return ok(undefined);
    },
  };
  return { ...sharer, shared: () => messages };
};
