export type Clock = {
  readonly now: () => Date;
};

export type Pause = (milliseconds: number) => Promise<void>;
