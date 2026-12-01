import { getLocales } from "expo-localization";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { AppRoot } from "../AppRoot";
import { deps } from "../composition";
import { initI18n } from "../i18n";
import { useFontsSettled } from "../ui/fonts";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [i18nReady, setI18nReady] = useState(false);
  const fontsSettled = useFontsSettled();
  const ready = i18nReady && fontsSettled;

  useEffect(() => {
    initI18n(getLocales()[0]?.languageCode)
      .catch(() => initI18n("en"))
      .catch(() => undefined)
      .then(() => setI18nReady(true));
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);

  if (!ready) return null;

  return <AppRoot deps={deps} />;
}
