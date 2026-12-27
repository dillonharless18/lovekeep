const makeRelease = () => {
  let release = () => {};
  const released = new Promise<"released">((resolve) => (release = () => resolve("released")));
  return { release, released };
};

export const makeUnderWay = () => {
  let underWay: readonly Promise<void>[] = [];
  let holder = makeRelease();
  const heldNow = () => {
    const held = underWay;
    const { released } = holder;
    return {
      isOne: () => held.some((one) => underWay.includes(one)),
      ended: () => Promise.race([Promise.all(held).then(() => undefined), released]),
    };
  };
  return {
    heldNow,
    isOne: () => underWay.length > 0,
    ended: () => heldNow().ended(),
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
      holder.release();
      holder = makeRelease();
    },
  };
};
