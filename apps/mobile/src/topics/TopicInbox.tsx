import { MAX_TOPIC_LENGTH, type MemberId, type TopicView } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch, View } from "react-native";
import { Button } from "../ui/Button";
import { ListRow, Row } from "../ui/Rows";
import { Card, Chip, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { spacing } from "../ui/tokens";
import { canChangePrivacy } from "./core";
import { TopicAuthorAvatar } from "./TopicAuthorAvatar";
import { useTopicInbox, type TopicInboxState } from "./useTopicInbox";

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
    <Card>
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
  const [editing, setEditing] = useState(false);
  const context = t("topics.actionContext", { topic: topic.text });

  if (editing) return <TopicEditor topic={topic} you={props.you} inbox={inbox} onDone={() => setEditing(false)} />;

  return (
    <ListRow
      title={topic.text}
      titleTestID="topic-text"
      leading={<TopicAuthorAvatar topic={topic} />}
      trailing={topic.private && <Chip label={t("topics.private")} />}
      actions={
        <Row wrap>
          {!props.first && (
            <Button
              variant="secondary"
              label={t("topics.moveUp")}
              context={context}
              disabled={inbox.busy}
              onPress={() => inbox.move(topic.id, "up")}
            />
          )}
          {!props.last && (
            <Button
              variant="secondary"
              label={t("topics.moveDown")}
              context={context}
              disabled={inbox.busy}
              onPress={() => inbox.move(topic.id, "down")}
            />
          )}
          <Button
            variant="secondary"
            label={t("topics.edit")}
            context={context}
            disabled={inbox.busy}
            onPress={() => setEditing(true)}
          />
          <Button
            variant="secondary"
            label={t("topics.remove")}
            context={context}
            disabled={inbox.busy}
            onPress={() => inbox.remove(topic.id)}
          />
        </Row>
      }
    />
  );
};

export const TopicInbox = ({ you }: { readonly you: MemberId }) => {
  const { t } = useTranslation();
  const inbox = useTopicInbox();

  return (
    <View style={{ gap: spacing.md, alignSelf: "stretch" }}>
      <Heading level="heading">{t("topics.title")}</Heading>
      <QuickAdd inbox={inbox} />
      {inbox.problem && <Notice tone="error" message={t(inbox.problem, { max: MAX_TOPIC_LENGTH })} />}
      {inbox.loadFailed && (
        <>
          <Notice tone="error" message={t("common.unreachable")} />
          <Button label={t("common.retry")} onPress={inbox.load} />
        </>
      )}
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
    </View>
  );
};
