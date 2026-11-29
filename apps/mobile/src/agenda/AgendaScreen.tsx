import { UPCOMING_IMPORTANT_DATES_DAYS } from "@kin/shared";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useHousehold } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import { AgendaSections, useAgenda } from "./AgendaSections";
import { agendaTitle, importantDatesComingUp, whenItComesUp } from "./core";

export const AgendaScreen = () => {
  const { t } = useTranslation();
  const { language } = useHousehold();
  const { loaded, load } = useAgenda();

  if (loaded.kind === "loading") return null;

  if (loaded.kind === "unreachable") {
    return (
      <SafeAreaView style={ui.screen}>
        <ScrollView contentContainerStyle={ui.content}>
          <Text accessibilityRole="header" style={ui.title}>
            {t("agenda.title")}
          </Text>
          <Text style={ui.body}>{t("common.unreachable")}</Text>
          <Pressable accessibilityRole="button" onPress={load} style={ui.button}>
            <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const comingUp = importantDatesComingUp(loaded.agenda);

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text accessibilityRole="header" style={ui.title}>
          {t(agendaTitle(loaded.agenda))}
        </Text>
        <AgendaSections agenda={loaded.agenda} />

        <Text accessibilityRole="header" style={ui.heading}>
          {t("agenda.importantDates")}
        </Text>
        {comingUp.length === 0 && (
          <Text style={ui.hint}>{t("agenda.noImportantDates", { days: UPCOMING_IMPORTANT_DATES_DAYS })}</Text>
        )}
        {comingUp.map((upcoming) => (
          <View key={upcoming.importantDate.id} style={ui.listRow}>
            <Text style={ui.body}>{upcoming.importantDate.title}</Text>
            <Text style={ui.hint}>{whenItComesUp(upcoming, language, t)}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};
