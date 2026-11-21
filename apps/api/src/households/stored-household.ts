import type { Identity } from "../sessions/core";
import { signedInMemberOf } from "../testing/signed-in-member";
import type { Household } from "./core";
import type { HouseholdsRepository } from "./ports";

export const signedInMemberOfStored = async (
  householdsRepository: HouseholdsRepository,
  household: Household,
): Promise<Identity> => {
  const identity = signedInMemberOf(household);
  if (!(await householdsRepository.findByIdentity(identity))) {
    const created = await householdsRepository.create(household);
    if (!created.ok) throw new Error(created.error);
  }
  return identity;
};
