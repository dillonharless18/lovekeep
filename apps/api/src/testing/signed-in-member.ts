import { linkedIdentities, type Household } from "../households/core";

export const signedInMemberOf = (household: Household) => {
  const [identity] = linkedIdentities(household);
  if (!identity) throw new Error("The Household needs a linked Member to act for it");
  return identity;
};
