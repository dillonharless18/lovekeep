import { MAX_ANALYSIS_ITEM_LENGTH, type LocalDate } from "@kin/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { youAndPartner } from "../household/core";
import { ownerShown } from "../meetings/core";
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
import { dueShown, type ActionItemForm, type ListedActionItem, type OwnerGroup } from "./core";
import { useActionItems } from "./useActionItems";

const AddForm = (props: { readonly disabled: boolean; readonly onAdd: (form: ActionItemForm) => Promise<boolean> }) => {
  const { t } = useTranslation();
  const { you, partner } = youAndPartner(useHousehold());
  const [form, setForm] = useState<ActionItemForm>({ text: "", owner: you.id, dueOn: "" });
  const set = (changes: Partial<ActionItemForm>) => setForm({ ...form, ...changes });

  const add = async () => {
    if (await props.onAdd(form)) set({ text: "", dueOn: "" });
  };

  return (
    <Card>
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
      <Button label={t("actionItems.add")} disabled={props.disabled} onPress={add} />
    </Card>
  );
};

const ActionItemLine = (props: {
  readonly actionItem: ListedActionItem;
  readonly today: LocalDate;
  readonly busy: boolean;
  readonly onPress: () => void;
}) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const { actionItem } = props;
  const owner = ownerShown(actionItem.owner, household);
  const due = dueShown(actionItem, props.today, household.language);
  return (
    <Stack gap="sm">
      <Checkbox
        label={actionItem.text}
        details={[
          ...(owner.kind === "speaker" ? [t("actionItems.speakerOwner", { speaker: owner.speaker })] : []),
          ...(owner.kind === "no-one" ? [t("summary.noOwner")] : []),
          ...(due ? [t("summary.due", { day: due })] : []),
        ]}
        checked={actionItem.done}
        disabled={props.busy}
        onPress={props.onPress}
      />
      {actionItem.done && (
        <RowActions
          context={t("actionItems.undoContext", { text: actionItem.text })}
          busy={props.busy}
          actions={[{ label: t("actionItems.undo"), onPress: props.onPress }]}
        />
      )}
    </Stack>
  );
};

const OwnerCard = (props: {
  readonly group: OwnerGroup;
  readonly today: LocalDate;
  readonly busy: boolean;
  readonly onSetDone: (actionItem: ListedActionItem, done: boolean) => void;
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
      {actionItems.map((actionItem) => (
        <ActionItemLine
          key={actionItem.id}
          actionItem={actionItem}
          today={props.today}
          busy={props.busy}
          onPress={() => props.onSetDone(actionItem, !actionItem.done)}
        />
      ))}
    </Card>
  );
};

export const ActionItemsScreen = () => {
  const { t } = useTranslation();
  const { groups, today, loadFailed, problem, busy, load, add, setDone } = useActionItems();
  const scroll = useRef<ScrollViewInstance>(null);
  return (
    <Screen ref={scroll}>
      <Heading>{t("actionItems.title")}</Heading>
      <Text tone="muted">{t("actionItems.intro")}</Text>
      <AddForm disabled={busy || !groups} onAdd={add} />
      {problem && (
        <ScrollAnchor onPlaced={(y) => scroll.current?.scrollTo({ y, animated: true })}>
          <Notice tone="error" message={t(problem, { max: MAX_ANALYSIS_ITEM_LENGTH })} />
        </ScrollAnchor>
      )}
      {loadFailed && <UnreachableNotice onRetry={load} />}
      {groups?.map((group) => (
        <OwnerCard
          key={group.owner?.id ?? "owner-to-confirm"}
          group={group}
          today={today}
          busy={busy}
          onSetDone={setDone}
        />
      ))}
    </Screen>
  );
};
