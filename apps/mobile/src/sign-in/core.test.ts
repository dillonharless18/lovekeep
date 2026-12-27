import { err, ok } from "@lovekeep/shared";
import { credentialFrom, providersToOffer } from "./core";

describe("providersToOffer", () => {
  it("waits until every provider has said whether it's available", () => {
    expect(providersToOffer({ google: true })).toEqual({ kind: "checking" });
  });

  it("puts Apple first, as the App Store requires when Google is offered", () => {
    expect(providersToOffer({ google: true, apple: true })).toEqual({
      kind: "offer",
      providers: ["apple", "google"],
    });
  });

  it("offers only the providers this device can use", () => {
    expect(providersToOffer({ apple: true, google: false })).toEqual({
      kind: "offer",
      providers: ["apple"],
    });
  });

  it("never offers Google without Apple, which the App Store requires alongside it", () => {
    expect(providersToOffer({ apple: false, google: true })).toEqual({ kind: "none" });
  });

  it("says when no provider is available", () => {
    expect(providersToOffer({ apple: false, google: false })).toEqual({ kind: "none" });
  });
});

describe("credentialFrom", () => {
  it("fails a sign-in that gave no identity token", () => {
    expect(credentialFrom(null, "Alex")).toEqual(err("failed"));
    expect(credentialFrom("", "Alex")).toEqual(err("failed"));
  });

  it("carries the given name only when the provider shared one", () => {
    expect(credentialFrom("token", "Alex")).toEqual(ok({ identityToken: "token", givenName: "Alex" }));
    expect(credentialFrom("token", null)).toEqual(ok({ identityToken: "token" }));
    expect(credentialFrom("token", "")).toEqual(ok({ identityToken: "token" }));
  });
});
