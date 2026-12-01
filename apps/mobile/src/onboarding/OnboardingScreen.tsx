import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";

const steps = ["topics", "meet", "summary", "agenda"] as const;
const promises = ["consent", "deletion", "training"] as const;

export const OnboardingScreen = () => {
  const { t } = useTranslation();

  return (
    <Screen>
      <Heading level="display">{t("onboarding.title")}</Heading>
      <Text variant="bodyStrong" tone="muted">
        {t("onboarding.tagline")}
      </Text>

      <Card>
        <Heading level="heading">{t("onboarding.howItWorks")}</Heading>
        {steps.map((step) => (
          <Text key={step}>{t(`onboarding.steps.${step}`)}</Text>
        ))}
      </Card>

      <Card tone="highlight">
        <Heading level="heading">{t("onboarding.privacyTitle")}</Heading>
        {promises.map((promise) => (
          <Text key={promise}>{t(`onboarding.privacy.${promise}`)}</Text>
        ))}
      </Card>

      <Text variant="small" tone="muted">
        {t("onboarding.notTherapy")}
      </Text>
      <Button label={t("onboarding.getStarted")} onPress={() => router.push("/sign-in")} />
    </Screen>
  );
};
