import { isIP } from "node:net";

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

export type CallerAddressSource =
  | { readonly trustedProxies?: readonly string[] | undefined; readonly callerAddressHeader?: undefined }
  | { readonly callerAddressHeader: string; readonly trustedProxies?: undefined };

type HeaderValue = string | readonly string[] | undefined;

// isIP accepts an IPv6 zone ("fe80::1%anything"), which is free text the header's sender chooses.
const isOneAddress = (value: string) => isIP(value) !== 0 && !value.includes("%");

export const callerAddress = ({ header, headers, addressWithoutHeader }: {
  readonly header: string | undefined;
  readonly headers: Readonly<Record<string, HeaderValue>>;
  readonly addressWithoutHeader: string;
}): string => {
  if (header === undefined) return addressWithoutHeader;
  const [value, ...others] = [headers[header] ?? []].flat();
  return value !== undefined && others.length === 0 && isOneAddress(value) ? value : addressWithoutHeader;
};
