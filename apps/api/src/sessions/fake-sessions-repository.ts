import type { ExternalIdentity } from "./core";
import type { SessionsRepository } from "./ports";

export const makeFakeSessionsRepository = (): SessionsRepository => {
  const sessions = new Map<string, ExternalIdentity>();

  return {
    save: async (token, identity) => {
      sessions.set(token, identity);
    },
    findIdentity: async (token) => sessions.get(token),
  };
};
