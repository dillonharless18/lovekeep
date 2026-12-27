// Expo loads this config as plain ESM, which can't resolve @lovekeep/shared's extensionless imports.
import { translations } from "../../packages/shared/src/i18n.ts";
import type { ConfigContext, ExpoConfig } from "expo/config";

const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

// Google's iOS sign-in returns to the app through a URL scheme, the iOS client
// ID reversed, and its config plugin refuses to run without one.
const googlePlugins = (): NonNullable<ExpoConfig["plugins"]> => {
  if (!googleIosClientId) return [];
  const iosUrlScheme = googleIosClientId.split(".").reverse().join(".");
  return [["@react-native-google-signin/google-signin", { iosUrlScheme }]];
};

// iOS shows a purpose string from Info.plist in the development language and from
// each language's InfoPlist.strings in that language:
// https://developer.apple.com/documentation/bundleresources/information-property-list
const audioPlugin = (): NonNullable<ExpoConfig["plugins"]>[number] => [
  "expo-audio",
  {
    microphonePermission: translations.en.permissions.microphone,
    enableBackgroundPlayback: false,
    enableBackgroundRecording: true,
  },
];

export default ({ config }: ConfigContext): ExpoConfig => {
  if (!config.name || !config.slug) throw new Error("app.json must set name and slug");
  return {
    ...config,
    name: config.name,
    slug: config.slug,
    plugins: [...(config.plugins ?? []), audioPlugin(), ...googlePlugins()],
    locales: Object.fromEntries(
      Object.entries(translations).map(([language, strings]) => [
        language,
        { ios: { NSMicrophoneUsageDescription: strings.permissions.microphone } },
      ]),
    ),
  };
};
