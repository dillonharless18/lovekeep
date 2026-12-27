import { MAX_ANALYSIS_ITEM_LENGTH, type LocalDate } from "@lovekeep/shared";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { youAndPartner } from "../household/core";
import { MemberChoice } from "../household/MemberChoice";
import { ListQuestion } from "../lists/ListQuestion";
import { useHousehold } from "../session/SessionProvider";
import { AvatarGroup } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { OptionalDateField } from "../ui/PickerField";
import { Fill, Row } from "../ui/Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { ActionItemLine, ProblemNotice } from "./ActionItemLine";
import {
  formToEdit,
  type ActionItemAdded,
  type ActionItemForm,
  type ActionItemProblem,
  type ListedActionItem,
  type OwnerGroup,
} from "./core";
import { useActionItems } from "./useActionItems";

const Fields = (props: {
  readonly form: ActionItemForm;
  readonly today: LocalDate;
  readonly timesAdded?: number;
  readonly set: (changes: Partial<ActionItemForm>) => void;
}) => {
  const { t } = useTranslation();
  const { language, timeZone } = useHousehold();
  const { form, set } = props;
  return (
    <>
      <TextField
        label={t("actionItems.text")}
        value={form.text}
        onChangeText={(text) => set({ text })}
        maxLength={MAX_ANALYSIS_ITEM_LENGTH}
      />
      <Text variant="label">{t("actionItems.owner")}</Text>
      <MemberChoice chosen={form.owner} onChoose={(owner) => set({ owner })} />
      <OptionalDateField
        key={props.timesAdded}
        label={t("actionItems.dueOn")}
        date={form.dueOn}
        today={props.today}
        timeZone={timeZone}
        language={language}
        onPick={(dueOn) => set({ dueOn })}
      />
    </>
  );
};

const AddForm = (props: {
  readonly today: LocalDate;
  readonly disabled: boolean;
  readonly added: ActionItemAdded | undefined;
  readonly onAdd: (form: ActionItemForm) => Promise<boolean>;
}) => {
  const { t } = useTranslation();
  const { you } = youAndPartner(useHousehold());
  const [form, setForm] = useState<ActionItemForm>({ text: "", owner: you.id, dueOn: null });
  const [timesAdded, setTimesAdded] = useState(0);
  const set = (changes: Partial<ActionItemForm>) => setForm((current) => ({ ...current, ...changes }));

  const add = async () => {
    if (!(await props.onAdd(form))) return;
    set({ text: "", dueOn: null });
    setTimesAdded(timesAdded + 1);
  };

  return (
    <Card>
      <Fields form={form} today={props.today} timesAdded={timesAdded} set={set} />
      {props.added && <Notice message={t("actionItems.added", props.added)} />}
      <Button label={t("actionItems.add")} disabled={props.disabled} onPress={add} />
    </Card>
  );
};

const EditForm = (props: {
  readonly text: string;
  readonly today: LocalDate;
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
      <Fields form={form} today={props.today} set={(changes) => setForm((current) => ({ ...current, ...changes }))} />
      {props.problem && <ProblemNotice problem={props.problem} />}
      <Button label={t("actionItems.save")} disabled={props.busy} onPress={() => props.onSave(form)} />
      <Button variant="secondary" label={t("actionItems.cancel")} disabled={props.busy} onPress={props.onCancel} />
    </Card>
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
          <Heading level="heading">{owner?.name ?? t("actionItems.noOwnerYet")}</Heading>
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
    question,
    startChange,
    busy,
    load,
    add,
    edit,
    remove,
    setDone,
    chooseOwner,
  } = useActionItems();
  const scroll = useRef<ScrollViewInstance>(null);

  const lineFor = (actionItem: ListedActionItem) => {
    const { id, text } = actionItem;
    const kind = change?.id === id ? change.kind : undefined;
    const form = kind === "edit" ? formToEdit(actionItem) : undefined;
    if (form) {
      return (
        <EditForm
          key={id}
          text={text}
          today={today}
          problem={question.problem}
          busy={busy}
          initial={form}
          onSave={(edited) => edit(id, edited)}
          onCancel={question.keep}
        />
      );
    }
    if (kind === "delete") {
      return (
        <ListQuestion
          key={id}
          asks="delete-action-item"
          text={t("actionItems.deleteQuestion", { text })}
          problem={question.problem && <ProblemNotice problem={question.problem} />}
          list={{ busy, question }}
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
        onChooseOwner={(owner) => chooseOwner(actionItem, owner)}
        changes={{ heldBack: change?.kind === "edit", onChange: (next) => startChange({ id, kind: next }) }}
      />
    );
  };

  return (
    <Screen ref={scroll}>
      <Heading>{t("actionItems.title")}</Heading>
      <Text tone="muted">{t("actionItems.intro")}</Text>
      <AddForm today={today} disabled={busy || !groups} added={added} onAdd={add} />
      {problem && (
        <ScrollAnchor onPlaced={(y) => scroll.current?.scrollTo({ y, animated: true })}>
          <ProblemNotice problem={problem} />
        </ScrollAnchor>
      )}
      {loadFailed && <UnreachableNotice onRetry={load} />}
      {groups?.map((group) => (
        <OwnerCard key={group.owner?.id ?? "no-owner-yet"} group={group}>
          {lineFor}
        </OwnerCard>
      ))}
    </Screen>
  );
};
