import { MAX_OPEN_TOPICS, MAX_TOPIC_LENGTH, type MemberId, type TopicView } from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MemberChoice } from "../household/MemberChoice";
import { ListQuestion } from "../lists/ListQuestion";
import { Button } from "../ui/Button";
import { ListRow, Row, RowActions, Stack } from "../ui/Rows";
import { Card, Chip, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import {
  canChangePrivacy,
  editingTopic,
  losesPrivacy,
  newTopicForm,
  topicSaveFrom,
  type TopicAdded,
  type TopicEditing,
  type TopicForm,
  type TopicProblem,
} from "./core";
import { TopicAuthorAvatar } from "./TopicAuthorAvatar";
import type { TopicInboxState } from "./useTopicInbox";

const ProblemNotice = ({ problem }: { readonly problem: TopicProblem }) => {
  const { t } = useTranslation();
  return <Notice tone="error" message={t(problem, { max: MAX_TOPIC_LENGTH, limit: MAX_OPEN_TOPICS })} />;
};

const AddedNotice = ({ added }: { readonly added: TopicAdded }) => {
  const { t } = useTranslation();
  switch (added.kind) {
    case "private":
      return <Notice message={t("topics.addedPrivate")} />;
    case "named":
      return <Notice message={t("topics.added", { topic: added.text })} />;
    case "from-partner":
      return <Notice message={t("topics.addedFrom", { name: added.name, topic: added.text })} />;
  }
};

const PrivateSwitch = (props: {
  readonly label: string;
  readonly value: boolean;
  readonly disabled?: boolean;
  readonly onValueChange: (value: boolean) => void;
}) => (
  <Row spread>
    <Text>{props.label}</Text>
    <Switch
      accessibilityLabel={props.label}
      value={props.value}
      disabled={props.disabled}
      onValueChange={props.onValueChange}
    />
  </Row>
);

export const AddTopic = (props: {
  readonly inbox: TopicInboxState;
  readonly you: MemberId;
  readonly leads: boolean;
}) => {
  const { inbox, you, leads } = props;
  const { t } = useTranslation();
  const [form, setForm] = useState(() => newTopicForm(you));
  const set = (changes: Partial<TopicForm>) => setForm((current) => ({ ...current, ...changes }));

  const add = async () => {
    if (await inbox.add(form)) setForm(newTopicForm(you));
  };

  return (
    <Card testID="add-topic">
      <TextField
        label={t("topics.newTopic")}
        placeholder={t("topics.newTopicPlaceholder")}
        value={form.text}
        onChangeText={(text) => set({ text })}
        onSubmitEditing={add}
        returnKeyType="done"
        maxLength={MAX_TOPIC_LENGTH}
      />
      <MemberChoice
        chosen={form.author}
        labelOf={(name) => t("topics.from", { name })}
        onChoose={(author) => set({ author })}
      />
      {canChangePrivacy(form, you) && (
        <>
          <PrivateSwitch
            label={t("topics.addPrivate")}
            value={form.isPrivate}
            onValueChange={(isPrivate) => set({ isPrivate })}
          />
          {form.isPrivate && (
            <Text variant="small" tone="muted">
              {t("topics.privateHint")}
            </Text>
          )}
        </>
      )}
      {losesPrivacy(form, you) && <Notice message={t("topics.privateOnlyYourOwn")} />}
      {inbox.addingProblem && <ProblemNotice problem={inbox.addingProblem} />}
      {inbox.added && <AddedNotice added={inbox.added} />}
      <Button
        variant={leads ? "primary" : "secondary"}
        label={t("topics.add")}
        disabled={inbox.busy}
        onPress={add}
      />
    </Card>
  );
};

const TopicEditor = (props: {
  readonly topic: TopicView;
  readonly you: MemberId;
  readonly inbox: TopicInboxState;
  readonly onDone: () => void;
}) => {
  const { inbox } = props;
  const { t } = useTranslation();
  const [editing, setEditing] = useState(() => editingTopic(props.topic));
  const { opened } = editing;
  const set = (changes: Partial<TopicEditing>) => setEditing((current) => ({ ...current, ...changes }));

  const save = async () => {
    const saving = topicSaveFrom(editing, props.you);
    if (saving.kind === "send") set({ alreadySent: saving.changes });
    if (await inbox.edit(opened.id, saving)) props.onDone();
  };
  return (
    <Card shape="tile">
      <TextField
        label={t("topics.editTopic")}
        value={editing.text}
        onChangeText={(text) => set({ text })}
        maxLength={MAX_TOPIC_LENGTH}
        autoFocus
      />
      {canChangePrivacy(opened, props.you) && (
        <PrivateSwitch
          label={t("topics.private")}
          value={editing.isPrivate}
          disabled={inbox.busy}
          onValueChange={(isPrivate) => set({ isPrivate })}
        />
      )}
      <Row wrap>
        <Button label={t("topics.save")} disabled={inbox.busy} onPress={save} />
        <Button label={t("topics.cancel")} variant="secondary" disabled={inbox.busy} onPress={props.onDone} />
      </Row>
    </Card>
  );
};

const TopicRow = (props: {
  readonly topic: TopicView;
  readonly you: MemberId;
  readonly first: boolean;
  readonly last: boolean;
  readonly inbox: TopicInboxState;
}) => {
  const { topic, inbox } = props;
  const { question } = inbox;
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const context = t("topics.actionContext", { topic: topic.text });

  if (editing) return <TopicEditor topic={topic} you={props.you} inbox={inbox} onDone={() => setEditing(false)} />;
  if (question.about === topic.id) {
    return (
      <ListQuestion
        asks="remove-topic"
        text={t("topics.removeQuestion", { topic: topic.text })}
        problem={question.problem && <ProblemNotice problem={question.problem} />}
        list={inbox}
        onConfirm={() => inbox.remove(topic.id)}
      />
    );
  }

  return (
    <ListRow
      title={topic.text}
      titleTestID="topic-text"
      leading={<TopicAuthorAvatar topic={topic} />}
      trailing={topic.private && <Chip label={t("topics.private")} />}
      actions={
        <RowActions
          context={context}
          busy={inbox.busy}
          actions={[
            !props.first && { label: t("topics.moveUp"), onPress: () => inbox.move(topic.id, "up") },
            !props.last && { label: t("topics.moveDown"), onPress: () => inbox.move(topic.id, "down") },
            { label: t("topics.edit"), onPress: () => setEditing(true) },
            { label: t("topics.remove"), onPress: () => question.ask(topic.id) },
          ]}
        />
      }
    />
  );
};

export const TopicInbox = (props: {
  readonly inbox: TopicInboxState;
  readonly you: MemberId;
  readonly onTryAgain: () => void;
}) => {
  const { inbox, you } = props;
  const { t } = useTranslation();

  return (
    <Stack>
      <Heading level="heading">{t("topics.title")}</Heading>
      {inbox.problem && <ProblemNotice problem={inbox.problem} />}
      {inbox.loadFailed && <UnreachableNotice onRetry={props.onTryAgain} />}
      {inbox.topics?.length === 0 && (
        <Text variant="small" tone="muted">
          {t("topics.empty")}
        </Text>
      )}
      {inbox.topics?.map((topic, index, topics) => (
        <TopicRow
          key={topic.id}
          topic={topic}
          you={you}
          first={index === 0}
          last={index === topics.length - 1}
          inbox={inbox}
        />
      ))}
    </Stack>
  );
};
