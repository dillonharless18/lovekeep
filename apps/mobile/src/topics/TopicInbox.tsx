import { MAX_TOPIC_LENGTH, type MemberId, type TopicView } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { ui } from "../ui/styles";
import { useTopicInbox, type TopicInboxState } from "./useTopicInbox";

// A small text button, labelled for screen readers with the Topic it acts on.
const RowButton = (props: {
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={props.accessibilityLabel}
    accessibilityState={{ disabled: props.disabled }}
    disabled={props.disabled}
    onPress={props.onPress}
    hitSlop={8}
  >
    <Text style={ui.link}>{props.label}</Text>
  </Pressable>
);

const PrivateSwitch = (props: {
  readonly label: string;
  readonly value: boolean;
  readonly onValueChange: (value: boolean) => void;
}) => (
  <View style={styles.switchRow}>
    <Text style={ui.body}>{props.label}</Text>
    <Switch accessibilityLabel={props.label} value={props.value} onValueChange={props.onValueChange} />
  </View>
);

// Typing a Topic and pressing Add is all it takes.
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
    <View style={styles.quickAdd}>
      <TextInput
        accessibilityLabel={t("topics.newTopic")}
        placeholder={t("topics.newTopicPlaceholder")}
        style={ui.input}
        value={text}
        onChangeText={setText}
        onSubmitEditing={add}
        returnKeyType="done"
        maxLength={MAX_TOPIC_LENGTH}
      />
      <PrivateSwitch label={t("topics.addPrivate")} value={isPrivate} onValueChange={setPrivate} />
      {isPrivate && <Text style={ui.hint}>{t("topics.privateHint")}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: inbox.busy }}
        disabled={inbox.busy}
        onPress={add}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{t("topics.add")}</Text>
      </Pressable>
    </View>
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
  const [editing, setEditing] = useState<{ text: string; isPrivate: boolean }>();
  const named = { topic: topic.text };

  if (editing) {
    const save = async () => {
      if (await inbox.edit(topic.id, editing.text, editing.isPrivate)) setEditing(undefined);
    };
    return (
      <View style={styles.row}>
        <TextInput
          accessibilityLabel={t("topics.editTopic")}
          style={ui.input}
          value={editing.text}
          onChangeText={(text) => setEditing({ ...editing, text })}
          maxLength={MAX_TOPIC_LENGTH}
          autoFocus
        />
        {/* Only its author decides whether a Topic is private. */}
        {topic.author === props.you && (
          <PrivateSwitch
            label={t("topics.private")}
            value={editing.isPrivate}
            onValueChange={(isPrivate) => setEditing({ ...editing, isPrivate })}
          />
        )}
        <View style={styles.actions}>
          <RowButton
            label={t("topics.save")}
            accessibilityLabel={t("topics.save")}
            disabled={inbox.busy}
            onPress={save}
          />
          <RowButton
            label={t("topics.cancel")}
            accessibilityLabel={t("topics.cancel")}
            disabled={inbox.busy}
            onPress={() => setEditing(undefined)}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <Text testID="topic-text" style={ui.body}>
        {topic.text}
      </Text>
      {topic.private && <Text style={styles.privateTag}>{t("topics.private")}</Text>}
      <View style={styles.actions}>
        {!props.first && (
          <RowButton
            label={t("topics.moveUp")}
            accessibilityLabel={t("topics.moveUpLabel", named)}
            disabled={inbox.busy}
            onPress={() => inbox.move(topic.id, "up")}
          />
        )}
        {!props.last && (
          <RowButton
            label={t("topics.moveDown")}
            accessibilityLabel={t("topics.moveDownLabel", named)}
            disabled={inbox.busy}
            onPress={() => inbox.move(topic.id, "down")}
          />
        )}
        <RowButton
          label={t("topics.edit")}
          accessibilityLabel={t("topics.editLabel", named)}
          disabled={inbox.busy}
          onPress={() => setEditing({ text: topic.text, isPrivate: topic.private })}
        />
        <RowButton
          label={t("topics.remove")}
          accessibilityLabel={t("topics.removeLabel", named)}
          disabled={inbox.busy}
          onPress={() => inbox.remove(topic.id)}
        />
      </View>
    </View>
  );
};

// The Topic Inbox on the home screen: quick-add at the top, then the Topics
// in the Household's order.
export const TopicInbox = ({ you }: { readonly you: MemberId }) => {
  const { t } = useTranslation();
  const inbox = useTopicInbox();

  return (
    <View style={styles.inbox}>
      <Text accessibilityRole="header" style={ui.heading}>
        {t("topics.title")}
      </Text>
      <QuickAdd inbox={inbox} />
      {inbox.problem && (
        <Text accessibilityRole="alert" style={ui.error}>
          {t(inbox.problem, { max: MAX_TOPIC_LENGTH })}
        </Text>
      )}
      {inbox.loadFailed && (
        <View style={styles.inbox}>
          <Text accessibilityRole="alert" style={ui.error}>
            {t("common.unreachable")}
          </Text>
          <Pressable accessibilityRole="button" onPress={inbox.load} style={ui.button}>
            <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
          </Pressable>
        </View>
      )}
      {inbox.topics?.length === 0 && <Text style={ui.hint}>{t("topics.empty")}</Text>}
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

const styles = StyleSheet.create({
  inbox: { gap: 12, alignSelf: "stretch" },
  quickAdd: { gap: 10 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: {
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#ccc",
  },
  actions: { flexDirection: "row", gap: 20, flexWrap: "wrap" },
  privateTag: { fontSize: 13, fontWeight: "600", color: "#666" },
});
