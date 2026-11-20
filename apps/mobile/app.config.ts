import type { ConfigContext, ExpoConfig } from "expo/config";

// Kin's Google iOS OAuth client, as `<number>-<id>.apps.googleusercontent.com`.
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

// Google's iOS sign-in returns to the app through a URL scheme: the iOS client
// ID reversed. The config plugin refuses to run without one, so a build with
// no Google client leaves the plugin out, and the app offers Apple only.
const googlePlugins = (): NonNullable<ExpoConfig["plugins"]> => {
  if (!googleIosClientId) return [];
  const iosUrlScheme = googleIosClientId.split(".").reverse().join(".");
  return [["@react-native-google-signin/google-signin", { iosUrlScheme }]];
};

// Everything else is in app.json, which Expo passes in as `config`.
export default ({ config }: ConfigContext): ExpoConfig => {
  if (!config.name || !config.slug) throw new Error("app.json must set name and slug");
  return {
    ...config,
    name: config.name,
    slug: config.slug,
    plugins: [...(config.plugins ?? []), ...googlePlugins()],
  };
};
