import type { DeviceToken, Result } from "@kin/shared";
import type { SessionState } from "../session/core";

export type PushRegistrationFailure = "not-allowed" | "unavailable";

export type SignOutPlan =
  | { readonly kind: "unregister"; readonly token: DeviceToken }
  | { readonly kind: "sign-out" };

export const sessionToRegisterDeviceFor = (
  state: SessionState,
  lastAttemptedFor: string | undefined,
): string | undefined =>
  state.status === "ready" && state.sessionToken !== lastAttemptedFor ? state.sessionToken : undefined;

export const signOutPlan = (
  kept: DeviceToken | undefined,
  current: Result<DeviceToken, PushRegistrationFailure>,
): SignOutPlan => {
  const token = current.ok ? current.value : kept;
  return token ? { kind: "unregister", token } : { kind: "sign-out" };
};
