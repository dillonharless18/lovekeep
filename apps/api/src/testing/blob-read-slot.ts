import type { ReadSlot } from "../audio/ports";

export const readThroughBlobStorage = async (slot: Pick<ReadSlot, "url">) => {
  const response = await fetch(slot.url);
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
};
