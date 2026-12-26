import type { LocalDate } from "@lovekeep/shared";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActionItemLine, ProblemNotice } from "../action-items/ActionItemLine";
import type { ActionItemProblem, ListedActionItem } from "../action-items/core";
import { Button } from "../ui/Button";
import { Fill, Row, Stack } from "../ui/Rows";
import { Card, Chip } from "../ui/Surfaces";
import { Heading } from "../ui/Text";
import type { ActionItemsShown } from "./core";

export const OpenActionItems = (props: {
  readonly shown: ActionItemsShown;
  readonly today: LocalDate;
  readonly problem: ActionItemProblem | undefined;
  readonly busy: boolean;
  readonly setDone: (actionItem: ListedActionItem, done: boolean) => void;
}) => {
  const { t } = useTranslation();
  const { actionItems, openCount, hasMore } = props.shown;
  return (
    <Stack>
      <Row>
        <Fill>
          <Heading level="heading">{t("actionItems.title")}</Heading>
        </Fill>
        <Chip label={t("actionItems.open", { count: openCount })} />
      </Row>
      <Card>
        {props.problem && <ProblemNotice problem={props.problem} />}
        {actionItems.map((actionItem) => (
          <ActionItemLine
            key={actionItem.id}
            actionItem={actionItem}
            today={props.today}
            busy={props.busy}
            namesOwner
            onSetDone={() => props.setDone(actionItem, !actionItem.done)}
          />
        ))}
        {hasMore && (
          <Button variant="secondary" label={t("home.allActionItems")} onPress={() => router.push("/action-items")} />
        )}
      </Card>
    </Stack>
  );
};
