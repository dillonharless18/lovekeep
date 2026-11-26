import { UPCOMING_IMPORTANT_DATES_DAYS } from "@kin/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useHousehold, useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import {
  agendaMeetingLine,
  importantDatesComingUp,
  privateTopicsHint,
  screenAfterLoading,
  topicsToPreview,
  whenItComesUp,
  type AgendaScreen as AgendaScreenState,
} from "./core";

export const AgendaScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { language } = useHousehold();
  const [loaded, setLoaded] = useState<AgendaScreenState>({ kind: "loading" });

  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);

  useEffect(() => {
    fetchAgenda().then((result) => {
      const screen = screenAfterLoading(result);
      if (screen) setLoaded(screen);
    });
  }, [fetchAgenda]);

  const load = async () => {
    const screen = screenAfterLoading(await fetchAgenda());
    if (screen) setLoaded(screen);
  };

  if (loaded.kind === "loading") return null;

  if (loaded.kind === "unreachable") {
    return (
      <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
        <Text accessibilityRole="header" style={ui.title}>
          {t("agenda.title")}
        </Text>
        <Text style={ui.body}>{t("common.unreachable")}</Text>
        <Pressable accessibilityRole="button" onPress={load} style={ui.button}>
          <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const { agenda } = loaded;
  const meetingLine = agendaMeetingLine(agenda.meeting, language);
  const newTopics = topicsToPreview(agenda);
  const hint = privateTopicsHint(agenda);
  const comingUp = importantDatesComingUp(agenda);

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
      <Text accessibilityRole="header" style={ui.title}>
        {t("agenda.title")}
      </Text>
      <Text style={ui.body}>{t(meetingLine.key, meetingLine.values)}</Text>

      <Text accessibilityRole="header" style={ui.heading}>
        {t("agenda.newTopics")}
      </Text>
      {newTopics.length === 0 && <Text style={ui.hint}>{t("agenda.noNewTopics")}</Text>}
      {newTopics.map((topic) => (
        <View key={topic.id} style={ui.listRow}>
          <Text style={ui.body}>{topic.text}</Text>
          {topic.private && <Text style={ui.hint}>{t("topics.private")}</Text>}
        </View>
      ))}
      {hint && <Text style={ui.hint}>{t(hint)}</Text>}

      <Text accessibilityRole="header" style={ui.heading}>
        {t("agenda.importantDates")}
      </Text>
      {comingUp.length === 0 && <Text style={ui.hint}>{t("agenda.noImportantDates", { days: UPCOMING_IMPORTANT_DATES_DAYS })}</Text>}
      {comingUp.map((upcoming) => (
        <View key={upcoming.importantDate.id} style={ui.listRow}>
          <Text style={ui.body}>{upcoming.importantDate.title}</Text>
          <Text style={ui.hint}>{whenItComesUp(upcoming, language, t)}</Text>
        </View>
      ))}
    </ScrollView>
  );
};
