import { sameIdentity, type Identity } from "./core";
import type { SessionsRepository } from "./ports";

export const makeFakeSessionsRepository = (): SessionsRepository => {
  const sessions = new Map<string, Identity>();

  return {
    save: async (token, identity) => {
      sessions.set(token, identity);
    },
    findIdentity: async (token) => sessions.get(token),
    // A Map keeps insertion order, so an identity's tokens are oldest first.
    keepNewest: async (identity, count) => {
      const tokens = [...sessions].filter(([, owner]) => sameIdentity(owner, identity));
      for (const [token] of tokens.slice(0, Math.max(0, tokens.length - count))) {
        sessions.delete(token);
      }
    },
  };
};
