// Why a call to the Kin API failed. The API port returns these, and the
// session core decides what each one leads to.

// Failures any signed-in call can meet: the API no longer accepts the session
// token, or Kin couldn't be reached at all.
export type RequestFailure = "signed-out" | "unreachable";

export type SignInError = "invalid-identity-token" | "unreachable";
export type LoadCoupleError = "couple-not-set-up" | RequestFailure;
export type SetUpCoupleError = "couple-already-set-up" | RequestFailure;
export type UpdateCoupleError = "couple-not-set-up" | RequestFailure;
export type SaveCoupleError = SetUpCoupleError | UpdateCoupleError;
