import { apiUrlFrom, canLoadPushRegistration, nativeGoogleSignInClientId, timeZoneFrom } from "./core";

describe("apiUrlFrom", () => {
  it("uses the configured API URL when there is one", () => {
    expect(apiUrlFrom("https://api.lovekeep.example", "192.168.1.20:8081")).toBe("https://api.lovekeep.example");
  });

  it("otherwise reaches the API on the computer whose Expo dev server the phone already reached", () => {
    expect(apiUrlFrom(undefined, "192.168.1.20:8081")).toBe("http://192.168.1.20:3000");
  });

  it("falls back to localhost when there is no dev server address", () => {
    expect(apiUrlFrom(undefined, undefined)).toBe("http://localhost:3000");
  });
});

describe("nativeGoogleSignInClientId", () => {
  const iosApp = { os: "ios", inExpoGo: false };

  it("gives the iOS client id, so Google's native module loads, only on iOS outside Expo Go", () => {
    expect(nativeGoogleSignInClientId("client-id", iosApp)).toBe("client-id");
  });

  it.each([
    ["no client id", undefined, iosApp],
    ["an empty client id", "", iosApp],
    ["Android", "client-id", { os: "android", inExpoGo: false }],
    ["Expo Go, which lacks Google's native module", "client-id", { os: "ios", inExpoGo: true }],
  ])("gives none with %s", (_, clientId, platform) => {
    expect(nativeGoogleSignInClientId(clientId, platform)).toBeUndefined();
  });
});

describe("canLoadPushRegistration", () => {
  it("can't in Expo Go on Android, which dropped remote push in SDK 53", () => {
    expect(canLoadPushRegistration({ os: "android", inExpoGo: true })).toBe(false);
  });

  it.each([
    ["Android outside Expo Go", { os: "android", inExpoGo: false }],
    ["iOS in Expo Go", { os: "ios", inExpoGo: true }],
    ["iOS outside Expo Go", { os: "ios", inExpoGo: false }],
  ])("can on %s", (_, platform) => {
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
