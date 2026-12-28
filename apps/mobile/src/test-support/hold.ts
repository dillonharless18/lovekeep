export const makeHold = () => {
  let held: Promise<void> | undefined;
  return {
    held: () => held,
    hold: () => {
      let release = () => {};
      const holding = new Promise<void>((released) => (release = released));
      held = holding;
      return () => {
        if (held === holding) held = undefined;
        release();
      };
    },
  };
};
