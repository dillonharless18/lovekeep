import { LoveLanguage } from "@lovekeep/shared";
import { useTranslation } from "react-i18next";
import { useHousehold } from "../session/SessionProvider";
import { memberColourOf } from "../ui/core";
import { Row } from "../ui/Rows";
import { Card, Chip, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { chosenBy, whoseChoice } from "./core";

const Meaning = ({ loveLanguage }: { readonly loveLanguage: LoveLanguage }) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const choices = chosenBy(household, loveLanguage);
  return (
    <Card>
      <Heading level="heading">{t(`loveLanguages.names.${loveLanguage}`)}</Heading>
      <Text>{t(`loveLanguages.descriptions.${loveLanguage}`)}</Text>
      {choices.length > 0 && (
        <Row wrap>
          {choices.map((choice) => (
            <Chip key={choice.memberId} label={whoseChoice(choice, t)} tone={memberColourOf(household, choice.memberId) ?? "neutral"} />
          ))}
        </Row>
      )}
    </Card>
  );
};

export const LoveLanguageMeaningsScreen = () => {
  const { t } = useTranslation();
  return (
    <Screen>
      <Heading>{t("loveLanguages.meaningsTitle")}</Heading>
      <Text tone="muted">{t("loveLanguages.meaningsIntro")}</Text>
      {LoveLanguage.options.map((loveLanguage) => (
        <Meaning key={loveLanguage} loveLanguage={loveLanguage} />
      ))}
      <Text variant="small" tone="muted">
        {t("loveLanguages.credit")}
      </Text>
    </Screen>
  );
};
