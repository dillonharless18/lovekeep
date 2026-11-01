import type { SessionStore } from "./ports";

export const makeFakeSessionStore = (initialToken?: string): SessionStore => {
  let sessionToken = initialToken;
  return {
    load: async () => sessionToken,
    save: async (token) => {
      sessionToken = token;
    },
    clear: async () => {
      sessionToken = undefined;
    },
  };
};
