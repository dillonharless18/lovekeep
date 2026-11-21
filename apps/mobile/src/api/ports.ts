import type {
  HouseholdChanges,
  HouseholdExport,
  HouseholdSetup,
  HouseholdView,
  Result,
  SignInRequest,
  SignInResponse,
} from "@kin/shared";

import type {
  DeleteHouseholdError,
  ExportHouseholdError,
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
  // Deletes the Household and all its data for real, and ends every session
  // of its Members, this one included.
  readonly deleteHousehold: (
    sessionToken: string,
  ) => Promise<Result<void, DeleteHouseholdError>>;
  readonly exportHousehold: (
    sessionToken: string,
  ) => Promise<Result<HouseholdExport, ExportHouseholdError>>;
};
