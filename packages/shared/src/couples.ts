import { z } from "zod";

// Branded, so code past the boundary only ever sees ids that were validated.
export const CoupleId = z.uuid().brand<"CoupleId">();
export type CoupleId = z.infer<typeof CoupleId>;

export const CoupleView = z.object({
  id: CoupleId,
  memberNames: z.tuple([z.string(), z.string()]),
});
export type CoupleView = z.infer<typeof CoupleView>;

// The Couple the all-fakes backend is seeded with, and the one the walking
// skeleton app asks for. Ticket 02 replaces this with the signed-in Couple.
export const DEMO_COUPLE_ID = CoupleId.parse(
  "6f1c1e2a-8a43-4c1a-9d6e-0b7e8f6d2c11",
);
