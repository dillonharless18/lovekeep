// The current time. Shells read it here and hand it to the core as `now`.
export type Clock = {
  readonly now: () => Date;
};
