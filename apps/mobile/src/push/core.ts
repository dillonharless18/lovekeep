import type { DeviceErrors, DeviceToken } from "@kin/shared";
import type { RequestFailure, SessionState } from "../session/core";

export type RegisterDeviceError = DeviceErrors["register"] | RequestFailure;
export type PushRegistrationFailure = "not-allowed" | "unavailable";

export type DeviceRegistration = {
  readonly sessionToken: string;
  readonly token: DeviceToken;
};

export const sessionToRegisterDeviceFor = (
  state: SessionState,
  lastAttemptedFor: string | undefined,
): string | undefined =>
  state.status === "ready" && state.sessionToken !== lastAttemptedFor ? state.sessionToken : undefined;
