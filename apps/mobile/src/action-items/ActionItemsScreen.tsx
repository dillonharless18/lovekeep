import { MAX_ANALYSIS_ITEM_LENGTH, type LocalDate } from "@kin/shared";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { youAndPartner } from "../household/core";
import { ownerShown } from "../meetings/core";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold } from "../session/SessionProvider";
import { AvatarGroup } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { Choice, Choices } from "../ui/Choice";
import { memberColourOf } from "../ui/core";
import { Fill, Row, RowActions, Stack } from "../ui/Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import {
  actionsFor,
  dueShown,
  formToEdit,
  type ActionItemAction,
  type ActionItemAdded,
  type ActionItemChange,
  type ActionItemForm,
  type ActionItemProblem,
  type ListedActionItem,
  type OwnerGroup,
} from "./core";
import { useActionItems } from "./useActionItems";

export const ProblemNotice = ({ problem }: { readonly problem: ActionItemProblem }) => {
  const { t } = useTranslation();
  return <Notice tone="error" message={t(problem, { max: MAX_ANALYSIS_ITEM_LENGTH })} />;
};

const Fields = ({ form, set }: { readonly form: ActionItemForm; readonly set: (changes: Partial<ActionItemForm>) => void }) => {
  const { t } = useTranslation();
  const { you, partner } = youAndPartner(useHousehold());
  return (
    <>
      <TextField
        label={t("actionItems.text")}
        value={form.text}
        onChangeText={(text) => set({ text })}
        maxLength={MAX_ANALYSIS_ITEM_LENGTH}
      />
      <Text variant="label">{t("actionItems.owner")}</Text>
      <Choices>
        {[you, partner].map(({ id, name }) => (
          <Choice key={id} label={name} selected={form.owner === id} onPress={() => set({ owner: id })} />
        ))}
      </Choices>
      <TextField
        label={t("actionItems.dueOn")}
        value={form.dueOn}
        onChangeText={(dueOn) => set({ dueOn })}
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
      />
    </>
  );
};

const AddForm = (props: {
  readonly disabled: boolean;
  readonly added: ActionItemAdded | undefined;
  readonly onAdd: (form: ActionItemForm) => Promise<boolean>;
}) => {
  const { t } = useTranslation();
  const { you } = youAndPartner(useHousehold());
  const [form, setForm] = useState<ActionItemForm>({ text: "", owner: you.id, dueOn: "" });
  const set = (changes: Partial<ActionItemForm>) => setForm({ ...form, ...changes });

  const add = async () => {
    if (await props.onAdd(form)) set({ text: "", dueOn: "" });
  };

  return (
    <Card>
      <Fields form={form} set={set} />
      {props.added && <Notice message={t("actionItems.added", props.added)} />}
      <Button label={t("actionItems.add")} disabled={props.disabled} onPress={add} />
    </Card>
  );
};

const EditForm = (props: {
  readonly text: string;
  readonly problem: ActionItemProblem | undefined;
  readonly busy: boolean;
  readonly initial: ActionItemForm;
  readonly onSave: (form: ActionItemForm) => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState(props.initial);
  return (
    <Card tone="highlight" shape="tile" testID="action-item-editor">
      <Heading level="heading">{t("actionItems.editTitle", { text: props.text })}</Heading>
      <Fields form={form} set={(changes) => setForm({ ...form, ...changes })} />
      {props.problem && <ProblemNotice problem={props.problem} />}
      <Button label={t("actionItems.save")} disabled={props.busy} onPress={() => props.onSave(form)} />
      <Button variant="secondary" label={t("actionItems.cancel")} disabled={props.busy} onPress={props.onCancel} />
    </Card>
  );
};

export const ActionItemLine = (props: {
  readonly actionItem: ListedActionItem;
  readonly today: LocalDate;
  readonly busy: boolean;
  readonly onSetDone: () => void;
  readonly namesOwner?: boolean;
  readonly changes?: {
    readonly heldBack: boolean;
    readonly onChange: (kind: ActionItemChange["kind"]) => void;
  };
}) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const { actionItem, changes } = props;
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
        details={[
          ...(props.namesOwner && owner.kind === "member" ? [owner.member.name] : []),
          ...(owner.kind === "speaker" ? [t("actionItems.speakerOwner", { speaker: owner.speaker })] : []),
          ...(owner.kind === "no-one" ? [t("summary.noOwner")] : []),
          ...(due ? [t("summary.due", { day: due })] : []),
        ]}
        checked={actionItem.done}
        disabled={props.busy}
        onPress={props.onSetDone}
      />
      {actions.length > 0 && (
        <RowActions
          context={t("actionItems.actionContext", { text: actionItem.text })}
          busy={props.busy || changes?.heldBack === true}
          actions={actions.map((action) => ({ label: t(`actionItems.${action}`), onPress: onAction[action] }))}
        />
      )}
    </Stack>
  );
};

const OwnerCard = (props: {
  readonly group: OwnerGroup;
  readonly children: (actionItem: ListedActionItem) => ReactNode;
}) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const { owner, openCount, actionItems } = props.group;
  return (
    <Card>
      <Row>
        {owner && <AvatarGroup members={[{ name: owner.name, colour: memberColourOf(household, owner.id) }]} />}
        <Fill>
          <Heading level="heading">{owner?.name ?? t("actionItems.ownerToConfirm")}</Heading>
        </Fill>
        <Chip label={t("actionItems.open", { count: openCount })} />
      </Row>
      {actionItems.length === 0 && <Text tone="muted">{t("actionItems.none")}</Text>}
      {actionItems.map(props.children)}
    </Card>
  );
};

export const ActionItemsScreen = () => {
  const { t } = useTranslation();
  const {
    groups,
    added,
    today,
    loadFailed,
    problem,
    change,
    changeProblem,
    startChange,
    busy,
    load,
    add,
    edit,
    remove,
    setDone,
  } = useActionItems();
  const scroll = useRef<ScrollViewInstance>(null);

  const lineFor = (actionItem: ListedActionItem) => {
    const { id, text } = actionItem;
    const kind = change?.id === id ? change.kind : undefined;
    const form = kind === "edit" ? formToEdit(actionItem) : undefined;
    const cancel = () => startChange(undefined);
    if (form) {
      return (
        <EditForm
          key={id}
          text={text}
          problem={changeProblem}
          busy={busy}
          initial={form}
          onSave={(edited) => edit(id, edited)}
          onCancel={cancel}
        />
      );
    }
    if (kind === "delete") {
      return (
        <DestructiveQuestion
          key={id}
          asks="delete-action-item"
          shape="tile"
          text={t("actionItems.deleteQuestion", { text })}
          problem={changeProblem && <ProblemNotice problem={changeProblem} />}
          busy={busy}
          onKeep={cancel}
          onConfirm={() => remove(id)}
        />
      );
    }
    return (
      <ActionItemLine
        key={id}
        actionItem={actionItem}
        today={today}
        busy={busy}
        onSetDone={() => setDone(actionItem, !actionItem.done)}
        changes={{ heldBack: change?.kind === "edit", onChange: (next) => startChange({ id, kind: next }) }}
      />
    );
  };

  return (
    <Screen ref={scroll}>
      <Heading>{t("actionItems.title")}</Heading>
      <Text tone="muted">{t("actionItems.intro")}</Text>
      <AddForm disabled={busy || !groups} added={added} onAdd={add} />
      {problem && (
        <ScrollAnchor onPlaced={(y) => scroll.current?.scrollTo({ y, animated: true })}>
          <ProblemNotice problem={problem} />
        </ScrollAnchor>
      )}
      {loadFailed && <UnreachableNotice onRetry={load} />}
      {groups?.map((group) => (
        <OwnerCard key={group.owner?.id ?? "owner-to-confirm"} group={group}>
          {lineFor}
        </OwnerCard>
      ))}
    </Screen>
  );
};
