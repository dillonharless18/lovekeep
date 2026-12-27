import type { AgendaView } from "@lovekeep/shared";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicAuthorAvatar } from "../topics/TopicAuthorAvatar";
import { ListRow } from "../ui/Rows";
import { Chip, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import {
  agendaMeetingLine,
  agendaOnReturn,
  privateTopicsHint,
  screenAfterLoading,
  topicsToPreview,
} from "./core";

export const useAgenda = () => {
  const { call } = useSession();
  const fetchAgenda = useCallback(() => call((api, token) => api.getAgenda(token)), [call]);
  const { loaded, load, setLoaded } = useLoadedScreen(fetchAgenda, screenAfterLoading);
  const loadOnReturn = useCallback(async () => {
    const loadedAgain = screenAfterLoading(await fetchAgenda());
    setLoaded((current) => agendaOnReturn(current, loadedAgain));
  }, [fetchAgenda, setLoaded]);
  return { loaded, load, loadOnReturn };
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
