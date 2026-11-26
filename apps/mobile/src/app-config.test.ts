import { translations } from "@kin/shared";
import type { ConfigContext } from "expo/config";
import appConfig from "../app.config";

const configured = () =>
  appConfig({ config: { name: "Kin", slug: "kin", plugins: ["expo-router"] } } as ConfigContext);

describe("app.config", () => {
  it("records with expo-audio in the foreground only, asking for the microphone in the catalog's words", () => {
    expect(configured().plugins).toContainEqual([
      "expo-audio",
      {
        microphonePermission: translations.en.permissions.microphone,
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false,
      },
    ]);
  });

  it("gives iOS the microphone purpose string in every language the catalog has", () => {
    expect(configured().locales).toEqual({
      en: { ios: { NSMicrophoneUsageDescription: translations.en.permissions.microphone } },
    });
  });
});
