import type {
  HouseholdChanges,
  HouseholdSetup,
  HouseholdView,
  Result,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";

import type {
  LoadHouseholdError,
  SetUpHouseholdError,
  SignInError,
  UpdateHouseholdError,
} from "../session/core";

export type KinApi = {
  readonly signIn: (
    request: SignInRequest,
  ) => Promise<Result<SignInResponse, SignInError>>;
  readonly getHousehold: (
    sessionToken: string,
  ) => Promise<Result<HouseholdView, LoadHouseholdError>>;
  readonly setUpHousehold: (
    sessionToken: string,
    setup: HouseholdSetup,
  ) => Promise<Result<HouseholdView, SetUpHouseholdError>>;
  readonly updateHousehold: (
    sessionToken: string,
    changes: HouseholdChanges,
  ) => Promise<Result<HouseholdView, UpdateHouseholdError>>;
};
