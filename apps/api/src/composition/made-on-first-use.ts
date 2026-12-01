export type MadeOnFirstUse<T> = {
  readonly get: () => T;
  readonly ifMade: (use: (made: T) => Promise<void>) => Promise<void>;
};

export const madeOnFirstUse = <T>(make: () => T): MadeOnFirstUse<T> => {
  let made: T | undefined;
  return {
    get: () => (made ??= make()),
    ifMade: async (use) => {
      if (made !== undefined) await use(made);
    },
  };
};
