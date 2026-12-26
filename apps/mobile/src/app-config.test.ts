import { translations } from "@lovekeep/shared";
import type { ConfigContext, ExpoConfig } from "expo/config";
import appConfig from "../app.config";
import appJson from "../app.json";

type Plugin = NonNullable<ExpoConfig["plugins"]>[number];

const configured = () => appConfig({ config: appJson.expo } as ConfigContext);

const pluginName = (plugin: Plugin) => (Array.isArray(plugin) ? plugin[0] : plugin);

describe("app.config", () => {
  it("holds one expo-audio plugin entry: recording in the background, asking for the microphone in the catalog's words", () => {
    expect(configured().plugins?.filter((plugin) => pluginName(plugin) === "expo-audio")).toEqual([
      [
        "expo-audio",
        {
          microphonePermission: translations.en.permissions.microphone,
          enableBackgroundPlayback: false,
          enableBackgroundRecording: true,
        },
      ],
    ]);
  });

  it("follows the phone's light or dark appearance", () => {
    expect(configured().userInterfaceStyle).toBe("automatic");
  });

  it("gives iOS the microphone purpose string in every language the catalog has", () => {
    expect(configured().locales).toEqual({
      en: { ios: { NSMicrophoneUsageDescription: translations.en.permissions.microphone } },
    });
  });
});
