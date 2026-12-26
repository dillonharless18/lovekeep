import type { DeviceToken, MemberId } from "@lovekeep/shared";
import type { AwaitedReceipt } from "../devices/core";
import type { DeviceTokensRepository } from "../devices/ports";
import { samId } from "./households";

export const tokensOf = async (repository: Pick<DeviceTokensRepository, "devicesOf">, memberId: MemberId) =>
  (await repository.devicesOf(memberId)).map(({ token }) => token);

export const awaiting = (receiptId: string, token: DeviceToken, registeredAt: Date, sentAt: Date): AwaitedReceipt => ({
  receiptId,
  token,
  memberId: samId,
  registeredAt,
  sentAt,
});
