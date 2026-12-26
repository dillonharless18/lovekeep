import { translations, type Language } from "@lovekeep/shared";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";

const resources = Object.fromEntries(
  Object.entries(translations).map(([language, strings]) => [
    language,
    { translation: strings },
  ]),
);

export type Translate = (key: string, params?: Record<string, string | number>) => string;

const fallbackLanguage: Language = "en";

const isLanguage = (language: string | null | undefined): language is Language =>
  language != null && language in translations;

const i18n = createInstance().use(initReactI18next);

export const initI18n = (language: string | null | undefined) =>
  i18n.init({
    resources,
    lng: isLanguage(language) ? language : fallbackLanguage,
    fallbackLng: fallbackLanguage,
    // React already escapes rendered text.
    interpolation: { escapeValue: false },
  });
