let ending: Promise<void> | undefined;

export const uploadUnderWay = {
  isOne: () => ending !== undefined,
  ended: () => ending ?? Promise.resolve(),
  during: (upload: Promise<void>): Promise<void> => {
    const ended = upload.finally(() => {
      ending = undefined;
    });
    ending = ended.catch(() => {});
    return ended;
  },
};
