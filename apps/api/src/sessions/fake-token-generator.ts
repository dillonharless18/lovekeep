import type { TokenGenerator } from "./ports";

export const makeFakeTokenGenerator = (): TokenGenerator => {
  let issued = 0;
  return { newToken: () => `session-token-${++issued}` };
};
