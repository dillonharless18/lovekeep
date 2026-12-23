let underWay: readonly Promise<void>[] = [];

export const uploadUnderWay = {
  isOne: () => underWay.length > 0,
  ended: async () => {
    await Promise.all(underWay);
  },
  during: (upload: Promise<void>): Promise<void> => {
    const ended = upload.finally(() => {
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
