export const makeOneAtATime = () => {
  let lastInLine: Promise<unknown> = Promise.resolve();
  return <V>(step: () => Promise<V>): Promise<V> => {
    const turn = lastInLine.then(step);
    lastInLine = turn.catch(() => undefined);
    return turn;
  };
};
