import { describe, expect, it } from "vitest";
import type { SessionsRepository } from "./ports";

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

    it("keeps only an identity's newest sessions, leaving other identities alone", async () => {
      const repository = await makeRepository();
      const sam = { provider: "apple", subject: "apple-sam" } as const;
      await repository.save("alex-1", alex);
      await repository.save("sam-1", sam);
      await repository.save("alex-2", alex);
      await repository.save("alex-3", alex);

      await repository.keepNewest(alex, 2);

      expect(await repository.findIdentity("alex-1")).toBeUndefined();
      expect(await repository.findIdentity("alex-2")).toEqual(alex);
      expect(await repository.findIdentity("alex-3")).toEqual(alex);
      expect(await repository.findIdentity("sam-1")).toEqual(sam);
    });

    it("ends every session of an identity, leaving other identities signed in", async () => {
      const repository = await makeRepository();
      const sam = { provider: "apple", subject: "apple-sam" } as const;
      await repository.save("alex-phone", alex);
      await repository.save("sam-phone", sam);
      await repository.save("alex-tablet", alex);

      await repository.endSessionsOf(alex);

      expect(await repository.findIdentity("alex-phone")).toBeUndefined();
      expect(await repository.findIdentity("alex-tablet")).toBeUndefined();
      expect(await repository.findIdentity("sam-phone")).toEqual(sam);
    });

    it("ends sessions again, and for an identity with none, without complaint", async () => {
      const repository = await makeRepository();
      const sam = { provider: "apple", subject: "apple-sam" } as const;
      await repository.save("sam-phone", sam);
      await repository.save("alex-phone", alex);

      await repository.endSessionsOf(alex);
      await repository.endSessionsOf(alex);
      await repository.endSessionsOf({ provider: "apple", subject: "apple-never-signed-in" });

      expect(await repository.findIdentity("alex-phone")).toBeUndefined();
      expect(await repository.findIdentity("sam-phone")).toEqual(sam);
    });

    it("finds nothing for a token it never issued", async () => {
      const repository = await makeRepository();
      await repository.save("token-for-alex", alex);

      expect(await repository.findIdentity("some-other-token")).toBeUndefined();
    });
  });
};
