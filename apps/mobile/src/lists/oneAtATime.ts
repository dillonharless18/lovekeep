type InTurn = <V>(step: () => Promise<V>) => Promise<V>;

export const makeOneAtATime = (): InTurn => {
  let lastInLine: Promise<unknown> = Promise.resolve();
  return <V>(step: () => Promise<V>): Promise<V> => {
    const turn = lastInLine.then(step);
    lastInLine = turn.catch(() => undefined);
    return turn;
  };
};

export const makeOneWaiting = (inTurn: InTurn) => {
  let waiting: Promise<void> | undefined;
  return (step: () => Promise<void>): Promise<void> => {
    waiting ??= inTurn(() => {
      waiting = undefined;
      return step();
    });
    return waiting;
  };
};
