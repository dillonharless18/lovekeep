import { sameIdentity, type Identity } from "./core";
import type { SessionsRepository } from "./ports";

export const makeFakeSessionsRepository = () => {
  const sessions = new Map<string, Identity>();
  let outage: Error | undefined;
  const available = () => {
    if (outage) throw outage;
  };

  const repository: SessionsRepository = {
    save: async (token, identity) => {
      available();
      sessions.set(token, identity);
    },
    findIdentity: async (token) => {
      available();
      return sessions.get(token);
    },
    // A Map keeps insertion order, so an identity's tokens are oldest first.
    keepNewest: async (identity, count) => {
      available();
      const tokens = [...sessions].filter(([, owner]) => sameIdentity(owner, identity));
      for (const [token] of tokens.slice(0, Math.max(0, tokens.length - count))) {
        sessions.delete(token);
      }
    },
    endSessionsOf: async (identity) => {
      available();
      for (const [token, owner] of [...sessions]) {
        if (sameIdentity(owner, identity)) sessions.delete(token);
      }
    },
  };

  return {
    ...repository,
    isHeldBy: (token: string, identity: Identity) => {
      available();
      const owner = sessions.get(token);
      return owner !== undefined && sameIdentity(owner, identity);
    },
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
