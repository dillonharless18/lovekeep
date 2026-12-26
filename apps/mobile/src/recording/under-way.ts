export const makeUnderWay = () => {
  let underWay: readonly Promise<void>[] = [];
  return {
    isOne: () => underWay.length > 0,
    ended: async () => {
      await Promise.all(underWay);
    },
    during: (work: Promise<void>): Promise<void> => {
      const ended = work.finally(() => {
        underWay = underWay.filter((other) => other !== held);
      });
      const held = ended.catch(() => {});
      underWay = [...underWay, held];
      return ended;
    },
    release: () => {
      underWay = [];
    },
  };
};
