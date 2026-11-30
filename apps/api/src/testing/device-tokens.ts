import type { MemberId } from "@kin/shared";
import type { DeviceTokensRepository } from "../devices/ports";

export const tokensOf = async (repository: Pick<DeviceTokensRepository, "devicesOf">, memberId: MemberId) =>
  (await repository.devicesOf(memberId)).map(({ token }) => token);
