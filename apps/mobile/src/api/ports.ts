import type { CoupleId, CoupleView, Result } from "@kin/shared";

export type KinApiError = "couple-not-found" | "unreachable";

export type KinApi = {
  readonly getCouple: (
    coupleId: CoupleId,
  ) => Promise<Result<CoupleView, KinApiError>>;
};
