import type { PhoneId, Result } from "@lovekeep/shared";

export type PhoneIdStore = {
  readonly load: () => Promise<Result<PhoneId | undefined, "unavailable">>;
  readonly clear: () => Promise<Result<void, "unavailable">>;
  readonly save: (phoneId: PhoneId) => Promise<Result<void, "unavailable">>;
};

export type ThisPhone = {
  readonly id: () => Promise<PhoneId | undefined>;
  readonly forget: () => Promise<void>;
};
