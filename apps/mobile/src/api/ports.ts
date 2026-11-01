import type {
  CoupleChanges,
  CoupleSetup,
  CoupleView,
  Result,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";

// "signed-out": the API no longer accepts this session token.
type Failure = "signed-out" | "unreachable";

export type KinApi = {
  readonly signIn: (
    request: SignInRequest,
  ) => Promise<Result<SignInResponse, "invalid-identity-token" | "unreachable">>;
  readonly getCouple: (
    sessionToken: string,
  ) => Promise<Result<CoupleView, "couple-not-set-up" | Failure>>;
  readonly setUpCouple: (
    sessionToken: string,
    setup: CoupleSetup,
  ) => Promise<Result<CoupleView, "couple-already-set-up" | Failure>>;
  readonly updateCouple: (
    sessionToken: string,
    changes: CoupleChanges,
  ) => Promise<Result<CoupleView, "couple-not-set-up" | Failure>>;
};
