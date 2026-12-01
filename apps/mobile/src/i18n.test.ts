import { initI18n } from "./i18n";

const CONSENT_TITLE = "Are you both OK recording?";

describe("initI18n", () => {
  it.each([["a language Kin has no catalog for", "xx"], ["no language", undefined], ["a null language", null]])(
    "loads the English catalog for %s",
    async (_case, language) => {
      const t = await initI18n(language);

      expect(t("consent.title")).toBe(CONSENT_TITLE);
    },
  );
});
