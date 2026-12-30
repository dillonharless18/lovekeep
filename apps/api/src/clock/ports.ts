export type Clock = {
  readonly now: () => Date;
};

export type Pause = (ms: number, cutShort?: AbortSignal) => Promise<void>;
