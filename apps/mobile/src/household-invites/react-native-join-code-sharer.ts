import { err, ok } from "@lovekeep/shared";
import type { JoinCodeSharer } from "./ports";

export type ShareSheet = {
  readonly share: (content: { readonly message: string }) => Promise<unknown>;
};

export const makeReactNativeJoinCodeSharer = (shareSheet: ShareSheet): JoinCodeSharer => ({
  share: async (message) => {
    try {
      await shareSheet.share({ message });
      return ok(undefined);
    } catch {
      return err("share-failed");
    }
  },
});
