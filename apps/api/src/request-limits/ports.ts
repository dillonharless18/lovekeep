import type { RequestToCount, RequestWindow } from "./core";

export type RequestCounter = {
  readonly count: (request: RequestToCount) => Promise<RequestWindow>;
  readonly removeOver: (removal: { readonly now: Date; readonly atMost: number }) => Promise<number>;
};
