import { providersToOffer } from "./core";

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
