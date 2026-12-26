import { translations } from "@lovekeep/shared";
import { initI18n } from "./i18n";

describe("initI18n", () => {
  it.each([["a language Lovekeep has no catalog for", "xx"], ["no language", undefined], ["a null language", null]])(
    "loads the English catalog for %s",
    async (_case, language) => {
      const t = await initI18n(language);

      expect(t("consent.title")).toBe(translations.en.consent.title);
    },
  );
});
