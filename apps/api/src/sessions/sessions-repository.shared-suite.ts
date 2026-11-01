import { describe, expect, it } from "vitest";
import type { SessionsRepository } from "./ports";

// The single description of how any SessionsRepository behaves. Runs against
// the in-memory fake (fast suite) and the Postgres adapter (integration suite).
export const describeSessionsRepository = (
  name: string,
  makeRepository: () => Promise<SessionsRepository>,
) => {
  describe(`SessionsRepository: ${name}`, () => {
    const alex = { provider: "apple", subject: "apple-alex" } as const;

    it("finds the identity a session token was issued to", async () => {
      const repository = await makeRepository();
      await repository.save("token-for-alex", alex);

      expect(await repository.findIdentity("token-for-alex")).toEqual(alex);
    });

    it("finds nothing for a token it never issued", async () => {
      const repository = await makeRepository();
      await repository.save("token-for-alex", alex);

      expect(await repository.findIdentity("some-other-token")).toBeUndefined();
    });
  });
};
