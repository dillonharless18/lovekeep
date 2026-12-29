export type RequestWindow = {
  readonly requests: number;
  readonly resetsAt: Date;
};

export type RequestToCount = {
  readonly key: string;
  readonly windowMs: number;
  readonly now: Date;
};

export const isExpired = ({ resetsAt }: RequestWindow, now: Date) => resetsAt.getTime() <= now.getTime();

export const windowOpenedBy = ({ windowMs, now }: RequestToCount): RequestWindow => ({
  requests: 1,
  resetsAt: new Date(now.getTime() + windowMs),
});

export const isNew = ({ requests }: RequestWindow) => requests === 1;

export const isOverLimit = ({ requests }: RequestWindow, limit: number) => requests > limit;

export const msUntilReset = ({ resetsAt }: RequestWindow, now: Date) => resetsAt.getTime() - now.getTime();
