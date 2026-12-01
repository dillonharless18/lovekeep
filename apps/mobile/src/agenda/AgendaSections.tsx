import type { AgendaView } from "@kin/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicAuthorAvatar } from "../topics/TopicAuthorAvatar";
import { ListRow } from "../ui/Rows";
import { Chip, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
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
      <Text tone="muted">{t(meetingLine.key, meetingLine.values)}</Text>
      <Heading level="heading">{t("agenda.newTopics")}</Heading>
      {newTopics.length === 0 && (
        <Text variant="small" tone="muted">
          {t("agenda.noNewTopics")}
        </Text>
      )}
      {newTopics.map((topic) => (
        <ListRow
          key={topic.id}
          title={topic.text}
          leading={<TopicAuthorAvatar topic={topic} />}
          trailing={topic.private && <Chip label={t("topics.private")} />}
        />
      ))}
      {hint && <Notice message={t(hint)} />}
    </>
  );
};
