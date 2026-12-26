import type { PhoneId, Result } from "@kin/shared";

export type PhoneIdStore = {
  readonly load: () => Promise<Result<PhoneId | undefined, "unavailable">>;
  readonly save: (phoneId: PhoneId) => Promise<Result<void, "unavailable">>;
};

export type ThisPhone = () => Promise<PhoneId | undefined>;
