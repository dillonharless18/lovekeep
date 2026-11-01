import { getLocales } from "expo-localization";
import { useEffect, useState } from "react";
import { AppRoot } from "../AppRoot";
import { deps } from "../composition";
import { initI18n } from "../i18n";

export default function RootLayout() {
  const [i18nReady, setI18nReady] = useState(false);

  useEffect(() => {
    initI18n(getLocales()[0]?.languageCode).then(() => setI18nReady(true));
  }, []);

  if (!i18nReady) return null;

  return <AppRoot deps={deps} />;
}
