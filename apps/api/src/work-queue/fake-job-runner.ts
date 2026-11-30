import type { Job } from "./job";
import type { JobRunner } from "./ports";

export const makeFakeJobRunner = (options: { readonly failsWith?: Error } = {}) => {
  let attempts: readonly Job[] = [];
  const run: JobRunner = async (job) => {
    attempts = [...attempts, job];
    if (options.failsWith) throw options.failsWith;
  };
  return { run, attempts: () => attempts };
};
