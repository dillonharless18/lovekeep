import { MAX_ANALYSIS_ITEM_LENGTH, type LocalDate, type MemberId } from "@lovekeep/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { MemberChoice } from "../household/MemberChoice";
import { ownerShown, type OwnerShown } from "../meetings/core";
import { useHousehold } from "../session/SessionProvider";
import { Checkbox } from "../ui/Checkbox";
import { RowActions, Stack } from "../ui/Rows";
import { Notice } from "../ui/Surfaces";
import {
  actionsFor,
  dueShown,
  offersOwnerChoice,
  type ActionItemAction,
  type ActionItemChange,
  type ActionItemProblem,
  type ListedActionItem,
} from "./core";

export const ProblemNotice = ({ problem }: { readonly problem: ActionItemProblem }) => {
  const { t } = useTranslation();
  return <Notice tone="error" message={t(problem, { max: MAX_ANALYSIS_ITEM_LENGTH })} />;
};

type DetailsShown = {
  readonly owner: OwnerShown;
  readonly due: string | undefined;
  readonly namesOwner: boolean | undefined;
};

const ownerDetail = ({ owner, namesOwner }: DetailsShown, t: TFunction): string | undefined => {
  switch (owner.kind) {
    case "member":
      return namesOwner ? owner.member.name : undefined;
    case "speaker":
      return t("actionItems.speakerOwner", { speaker: owner.speaker });
    case "no-one":
      return namesOwner ? t("summary.noOwner") : undefined;
  }
};

const detailsOf = (shown: DetailsShown, t: TFunction) =>
  [ownerDetail(shown, t), shown.due ? t("summary.due", { day: shown.due }) : undefined].filter(
    (detail) => detail !== undefined,
  );

export const ActionItemLine = (props: {
  readonly actionItem: ListedActionItem;
  readonly today: LocalDate;
  readonly busy: boolean;
  readonly onSetDone: () => void;
  readonly namesOwner?: boolean;
  readonly onChooseOwner?: (owner: MemberId) => void;
  readonly changes?: {
    readonly heldBack: boolean;
    readonly onChange: (kind: ActionItemChange["kind"]) => void;
  };
}) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const { actionItem, changes, onChooseOwner } = props;
  const context = t("actionItems.actionContext", { text: actionItem.text });
  const owner = ownerShown(actionItem.owner, household);
  const due = dueShown(actionItem, props.today, household.language);
  const actions = actionsFor(actionItem).filter((action) => action === "undo" || changes);
  const onAction: Record<ActionItemAction, () => void> = {
    undo: props.onSetDone,
    edit: () => changes?.onChange("edit"),
    delete: () => changes?.onChange("delete"),
  };
  return (
    <Stack gap="sm">
      <Checkbox
        label={actionItem.text}
        details={detailsOf({ owner, due, namesOwner: props.namesOwner }, t)}
        checked={actionItem.done}
        disabled={props.busy}
        onPress={props.onSetDone}
      />
      {onChooseOwner && offersOwnerChoice(actionItem) && (
        <MemberChoice
          chosen={owner.kind === "member" ? owner.member.id : undefined}
          context={context}
          disabled={props.busy}
          onChoose={onChooseOwner}
        />
      )}
      {actions.length > 0 && (
        <RowActions
          context={context}
          busy={props.busy || changes?.heldBack === true}
          actions={actions.map((action) => ({ label: t(`actionItems.${action}`), onPress: onAction[action] }))}
        />
      )}
    </Stack>
  );
};
