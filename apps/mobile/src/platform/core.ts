export type PlatformFacts = { readonly os: string; readonly inExpoGo: boolean };

const DEV_API_PORT = 3000;

export const apiUrlFrom = (configuredUrl: string | undefined, devServerHostUri: string | undefined) =>
  configuredUrl ?? `http://${devServerHostUri?.split(":")[0] ?? "localhost"}:${DEV_API_PORT}`;

export const nativeGoogleSignInClientId = (
  iosClientId: string | undefined,
  { os, inExpoGo }: PlatformFacts,
): string | undefined => (iosClientId && os === "ios" && !inExpoGo ? iosClientId : undefined);

export const canLoadPushRegistration = ({ os, inExpoGo }: PlatformFacts) => !(os === "android" && inExpoGo);

export const timeZoneFrom = (
  calendars: readonly { readonly timeZone: string | null }[],
  systemTimeZone: () => string,
) => calendars[0]?.timeZone ?? systemTimeZone();
