import type { ProvidedContext } from "vitest";

// Vitest's own TestProject comes from vitest/node, whose types add the browser's globals to the whole API's typecheck.
export type IntegrationProject = {
  readonly provide: <Key extends keyof ProvidedContext & string>(key: Key, value: ProvidedContext[Key]) => void;
};
