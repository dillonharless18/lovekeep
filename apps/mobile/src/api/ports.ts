import type {
  CoupleChanges,
  CoupleSetup,
  CoupleView,
  Result,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";

import type {
  LoadCoupleError,
  SetUpCoupleError,
  SignInError,
  UpdateCoupleError,
} from "../session/core";

export type KinApi = {
  readonly signIn: (
    request: SignInRequest,
  ) => Promise<Result<SignInResponse, SignInError>>;
  readonly getCouple: (
    sessionToken: string,
  ) => Promise<Result<CoupleView, LoadCoupleError>>;
  readonly setUpCouple: (
    sessionToken: string,
    setup: CoupleSetup,
  ) => Promise<Result<CoupleView, SetUpCoupleError>>;
  readonly updateCouple: (
    sessionToken: string,
    changes: CoupleChanges,
  ) => Promise<Result<CoupleView, UpdateCoupleError>>;
};
