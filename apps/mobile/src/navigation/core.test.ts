import { showsBack, wayBackFrom } from "./core";

describe("showsBack", () => {
  it.each(["sign-in", "agenda", "consent", "household", "transcript"])("shows Back on %s, opened from another screen", (screen) => {
    expect(showsBack(screen)).toBe(true);
  });

  it.each(["onboarding", "setup", "index"])("shows no Back on %s, where a Member starts", (screen) => {
    expect(showsBack(screen)).toBe(false);
  });

  it("shows no Back on the recorder, where leaving would discard the recording without asking", () => {
    expect(showsBack("record")).toBe(false);
  });
});

describe("wayBackFrom", () => {
  it("goes back to the screen behind", () => {
    expect(wayBackFrom({ canGoBack: true })).toEqual({ kind: "back" });
  });

  it("goes home when nothing is behind, as when a link opened the app on this screen", () => {
    expect(wayBackFrom({ canGoBack: false })).toEqual({ kind: "home" });
  });
});
