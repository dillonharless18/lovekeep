import { MAX_TOPIC_LENGTH, type MemberId, type TopicView } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { Button } from "../ui/Button";
import { ListRow, Row, RowActions, Stack } from "../ui/Rows";
import { Card, Chip, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { Switch } from "../ui/Switch";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { canChangePrivacy, type TopicProblem } from "./core";
import { TopicAuthorAvatar } from "./TopicAuthorAvatar";
import { useTopicInbox, type TopicInboxState } from "./useTopicInbox";

const ProblemNotice = ({ problem }: { readonly problem: TopicProblem }) => {
  const { t } = useTranslation();
  return <Notice tone="error" message={t(problem, { max: MAX_TOPIC_LENGTH })} />;
};

const PrivateSwitch = (props: {
  readonly label: string;
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
}) => (
  <Row spread>
    <Text>{props.label}</Text>
    <Switch accessibilityLabel={props.label} value={props.value} onValueChange={props.onValueChange} />
  </Row>
);

const QuickAdd = ({ inbox }: { readonly inbox: TopicInboxState }) => {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [isPrivate, setPrivate] = useState(false);

  const add = async () => {
    if (await inbox.add(text, isPrivate)) {
      setText("");
      setPrivate(false);
    }
  };

  return (
    <Card>
      <TextField
        label={t("topics.newTopic")}
        placeholder={t("topics.newTopicPlaceholder")}
        value={text}
        onChangeText={setText}
        onSubmitEditing={add}
        returnKeyType="done"
        maxLength={MAX_TOPIC_LENGTH}
      />
      <PrivateSwitch label={t("topics.addPrivate")} value={isPrivate} onValueChange={setPrivate} />
      {isPrivate && (
        <Text variant="small" tone="muted">
          {t("topics.privateHint")}
        </Text>
      )}
      <Button label={t("topics.add")} disabled={inbox.busy} onPress={add} />
    </Card>
  );
};

const TopicEditor = (props: {
  readonly topic: TopicView;
  readonly you: MemberId;
  readonly inbox: TopicInboxState;
  readonly onDone: () => void;
}) => {
  const { topic, inbox } = props;
  const { t } = useTranslation();
  const [editing, setEditing] = useState({ text: topic.text, isPrivate: topic.private });

  const save = async () => {
    if (await inbox.edit(topic, editing.text, editing.isPrivate)) props.onDone();
  };
  return (
    <Card shape="tile">
      <TextField
        label={t("topics.editTopic")}
        value={editing.text}
        onChangeText={(text) => setEditing({ ...editing, text })}
        maxLength={MAX_TOPIC_LENGTH}
        autoFocus
      />
      {canChangePrivacy(topic, props.you) && (
        <PrivateSwitch
          label={t("topics.private")}
          value={editing.isPrivate}
          onValueChange={(isPrivate) => setEditing({ ...editing, isPrivate })}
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
  const { t } = useTranslation();
  const [open, setOpen] = useState<"editor" | "removal">();
  const close = () => setOpen(undefined);
  const context = t("topics.actionContext", { topic: topic.text });

  if (open === "editor") return <TopicEditor topic={topic} you={props.you} inbox={inbox} onDone={close} />;
  if (open === "removal") {
    return (
      <DestructiveQuestion
        asks="remove-topic"
        shape="tile"
        text={t("topics.removeQuestion", { topic: topic.text })}
        problem={inbox.problem && inbox.problemAbout === topic.id && <ProblemNotice problem={inbox.problem} />}
        busy={inbox.busy}
        onKeep={() => {
          inbox.clearProblem();
          close();
        }}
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
            { label: t("topics.edit"), onPress: () => setOpen("editor") },
            { label: t("topics.remove"), onPress: () => setOpen("removal") },
          ]}
        />
      }
    />
  );
};

export const TopicInbox = ({ you }: { readonly you: MemberId }) => {
  const { t } = useTranslation();
  const inbox = useTopicInbox();

  return (
    <Stack>
      <Heading level="heading">{t("topics.title")}</Heading>
      <QuickAdd inbox={inbox} />
      {inbox.problem && !inbox.problemAbout && <ProblemNotice problem={inbox.problem} />}
      {inbox.loadFailed && <UnreachableNotice onRetry={inbox.load} />}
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
