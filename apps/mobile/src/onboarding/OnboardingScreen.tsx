import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ui } from "../ui/styles";

const steps = ["topics", "meet", "summary", "agenda"] as const;
const promises = ["consent", "deletion", "training"] as const;

export const OnboardingScreen = () => {
  const { t } = useTranslation();

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text style={ui.title}>{t("onboarding.title")}</Text>
        <Text style={ui.body}>{t("onboarding.tagline")}</Text>

        <Text style={ui.heading}>{t("onboarding.howItWorks")}</Text>
        {steps.map((step) => (
          <Text key={step} style={ui.body}>
            {t(`onboarding.steps.${step}`)}
          </Text>
        ))}

        <Text style={ui.heading}>{t("onboarding.privacyTitle")}</Text>
        {promises.map((promise) => (
          <Text key={promise} style={ui.body}>
            {t(`onboarding.privacy.${promise}`)}
          </Text>
        ))}

        <Text style={ui.hint}>{t("onboarding.notTherapy")}</Text>
        <Pressable
          accessibilityRole="button"
          style={ui.button}
          onPress={() => router.push("/sign-in")}
        >
          <Text style={ui.buttonLabel}>{t("onboarding.getStarted")}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};
