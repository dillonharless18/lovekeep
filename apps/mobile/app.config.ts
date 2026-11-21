import type { ConfigContext, ExpoConfig } from "expo/config";

const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

// Google's iOS sign-in returns to the app through a URL scheme, the iOS client
// ID reversed, and its config plugin refuses to run without one.
const googlePlugins = (): NonNullable<ExpoConfig["plugins"]> => {
  if (!googleIosClientId) return [];
  const iosUrlScheme = googleIosClientId.split(".").reverse().join(".");
  return [["@react-native-google-signin/google-signin", { iosUrlScheme }]];
};

export default ({ config }: ConfigContext): ExpoConfig => {
  if (!config.name || !config.slug) throw new Error("app.json must set name and slug");
  return {
    ...config,
    name: config.name,
    slug: config.slug,
    plugins: [...(config.plugins ?? []), ...googlePlugins()],
  };
};
