export type AppForeground = {
  readonly onReturn: (listener: () => void) => () => void;
};
