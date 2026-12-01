import { apiUrlFrom, canLoadNativeGoogleSignIn, canLoadPushRegistration, timeZoneFrom } from "./core";

describe("apiUrlFrom", () => {
  it("uses the configured API URL when there is one", () => {
    expect(apiUrlFrom("https://api.kin.example", "192.168.1.20:8081")).toBe("https://api.kin.example");
  });

  it("otherwise reaches the API on the computer whose Expo dev server the phone already reached", () => {
    expect(apiUrlFrom(undefined, "192.168.1.20:8081")).toBe("http://192.168.1.20:3000");
  });

  it("falls back to localhost when there is no dev server address", () => {
    expect(apiUrlFrom(undefined, undefined)).toBe("http://localhost:3000");
  });
});

describe("canLoadNativeGoogleSignIn", () => {
  const iosApp = { os: "ios", inExpoGo: false };

  it("loads Google's native module only on iOS, outside Expo Go, with an iOS client id", () => {
    expect(canLoadNativeGoogleSignIn("client-id", iosApp)).toBe(true);
  });

  it.each([
    ["no client id", undefined, iosApp],
    ["an empty client id", "", iosApp],
    ["Android", "client-id", { os: "android", inExpoGo: false }],
    ["Expo Go, which lacks Google's native module", "client-id", { os: "ios", inExpoGo: true }],
  ])("doesn't with %s", (_, clientId, platform) => {
    expect(canLoadNativeGoogleSignIn(clientId, platform)).toBe(false);
  });
});

describe("canLoadPushRegistration", () => {
  it("can't in Expo Go on Android, which dropped remote push in SDK 53", () => {
    expect(canLoadPushRegistration({ os: "android", inExpoGo: true })).toBe(false);
  });

  it.each([
    { os: "android", inExpoGo: false },
    { os: "ios", inExpoGo: true },
    { os: "ios", inExpoGo: false },
  ])("can on $os when Expo Go is $inExpoGo", (platform) => {
    expect(canLoadPushRegistration(platform)).toBe(true);
  });
});

describe("timeZoneFrom", () => {
  const system = () => "Europe/Lisbon";

  it("takes the time zone of the device's first calendar", () => {
    expect(timeZoneFrom([{ timeZone: "America/New_York" }, { timeZone: "Asia/Tokyo" }], system)).toBe("America/New_York");
  });

  it.each([
    ["no calendars", []],
    ["a first calendar without a time zone", [{ timeZone: null }]],
  ])("falls back to the system's time zone with %s", (_, calendars) => {
    expect(timeZoneFrom(calendars, system)).toBe("Europe/Lisbon");
  });
});
