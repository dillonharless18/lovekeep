import type { CoupleId, CoupleView, Result } from "@huddle/shared";

export type HuddleApiError = "couple-not-found" | "unreachable";

export type HuddleApi = {
  readonly getCouple: (
    coupleId: CoupleId,
  ) => Promise<Result<CoupleView, HuddleApiError>>;
};
