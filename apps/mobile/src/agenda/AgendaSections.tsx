import type { AgendaView } from "@kin/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { useHousehold, useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import {
  agendaMeetingLine,
  privateTopicsHint,
  screenAfterLoading,
  topicsToPreview,
  type AgendaScreen,
} from "./core";

export const useAgenda = () => {
  const { call } = useSession();
  const [loaded, setLoaded] = useState<AgendaScreen>({ kind: "loading" });

  const fetchAgenda = useCallback(
    async () => screenAfterLoading(await call((api, token) => api.getAgenda(token))),
    [call],
  );

  useEffect(() => {
    fetchAgenda().then((screen) => screen && setLoaded(screen));
  }, [fetchAgenda]);

  const load = async () => {
    const screen = await fetchAgenda();
    if (screen) setLoaded(screen);
  };

  return { loaded, load };
};

export const AgendaSections = ({ agenda }: { readonly agenda: AgendaView }) => {
  const { t } = useTranslation();
  const { language } = useHousehold();
  const meetingLine = agendaMeetingLine(agenda.meeting, language);
  const newTopics = topicsToPreview(agenda);
  const hint = privateTopicsHint(agenda);

  return (
    <>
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
    </>
  );
};
