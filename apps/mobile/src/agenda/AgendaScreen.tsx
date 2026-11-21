import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useHousehold, useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import {
  agendaMeetingLine,
  newTopicsIn,
  privateTopicsMayBeHidden,
  screenAfterLoading,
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
  const newTopics = newTopicsIn(agenda);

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
        <View key={topic.id} style={styles.topic}>
          <Text style={ui.body}>{topic.text}</Text>
          {topic.private && <Text style={ui.hint}>{t("topics.private")}</Text>}
        </View>
      ))}
      {privateTopicsMayBeHidden(agenda) && <Text style={ui.hint}>{t("agenda.privateHint")}</Text>}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  topic: { gap: 4, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#ccc" },
});
