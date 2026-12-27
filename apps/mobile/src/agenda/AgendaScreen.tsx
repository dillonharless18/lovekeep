import { UPCOMING_IMPORTANT_DATES_DAYS } from "@lovekeep/shared";
import { useTranslation } from "react-i18next";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { useHousehold } from "../session/SessionProvider";
import { ListRow } from "../ui/Rows";
import { Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { AgendaSections, useAgenda } from "./AgendaSections";
import { agendaTitle, importantDatesComingUp, whenItComesUp } from "./core";

export const AgendaScreen = () => {
  const { t } = useTranslation();
  const { language } = useHousehold();
  const { loaded, load, loadOnReturn } = useAgenda();
  useRefreshOnReturn(loadOnReturn, "already-loaded");

  if (loaded.kind === "loading") return <Screen />;

  if (loaded.kind === "unreachable") {
    return (
      <Screen>
        <Heading>{t("agenda.title")}</Heading>
        <UnreachableNotice onRetry={load} />
      </Screen>
    );
  }

  const comingUp = importantDatesComingUp(loaded.agenda);

  return (
    <Screen>
      <Heading>{t(agendaTitle(loaded.agenda))}</Heading>
      <AgendaSections agenda={loaded.agenda} />

      <Heading level="heading">{t("agenda.importantDates")}</Heading>
      {comingUp.length === 0 && (
        <Text variant="small" tone="muted">
          {t("agenda.noImportantDates", { days: UPCOMING_IMPORTANT_DATES_DAYS })}
        </Text>
      )}
      {comingUp.map((upcoming) => (
        <ListRow
          key={upcoming.importantDate.id}
          tone="highlight"
          title={upcoming.importantDate.title}
          detail={whenItComesUp(upcoming, language, t)}
        />
      ))}
    </Screen>
  );
};
