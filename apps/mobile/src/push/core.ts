import { PushData, type DeviceToken, type Result } from "@lovekeep/shared";
import { summaryOf } from "../meetings/core";
import type { RegisterDeviceTokenError, SessionState } from "../session/core";
import type { NotificationTap } from "./ports";

export type PushRegistrationFailure = "not-allowed" | "unavailable";

export type SignOutPlan =
  | { readonly kind: "unregister"; readonly token: DeviceToken }
  | { readonly kind: "sign-out" };

export const sessionToRegisterDeviceFor = (
  state: SessionState,
  lastAttemptedFor: string | undefined,
): string | undefined =>
  state.status === "ready" && state.sessionToken !== lastAttemptedFor ? state.sessionToken : undefined;

export const registeringIsRetried = (
  registered: Result<void, PushRegistrationFailure | RegisterDeviceTokenError>,
): boolean => !registered.ok && registered.error !== "not-allowed";

export const signOutPlan = (
  kept: DeviceToken | undefined,
  current: Result<DeviceToken, PushRegistrationFailure>,
): SignOutPlan => {
  const token = current.ok ? current.value : kept;
  return token ? { kind: "unregister", token } : { kind: "sign-out" };
};

export type TapDestination = ReturnType<typeof summaryOf>;

const destinationOfTap = (data: unknown): TapDestination | undefined => {
  const pushData = PushData.safeParse(data);
  if (!pushData.success) return undefined;
  const { opens } = pushData.data;
  switch (opens.kind) {
    case "summary":
      return summaryOf(opens.meetingId);
  }
};

export type TapFollowed =
  | { readonly kind: "wait" }
  | { readonly kind: "drop"; readonly tapId: string }
  | { readonly kind: "follow"; readonly tapId: string; readonly destination: TapDestination };

export const tapToFollow = (input: {
  readonly ready: boolean;
  readonly tap: NotificationTap | undefined;
  readonly lastFollowedId: string | undefined;
  readonly outsideLinksFollowed: boolean;
}): TapFollowed => {
  const { ready, tap, lastFollowedId, outsideLinksFollowed } = input;
  if (!ready || !tap || tap.id === lastFollowedId) return { kind: "wait" };
  const destination = outsideLinksFollowed ? destinationOfTap(tap.data) : undefined;
  return destination ? { kind: "follow", tapId: tap.id, destination } : { kind: "drop", tapId: tap.id };
};
