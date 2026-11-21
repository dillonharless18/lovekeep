import {
  formatMonth,
  MAX_IMPORTANT_DATE_TITLE_LENGTH,
  type ImportantDateKind,
  type ImportantDateView,
  type Language,
} from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useHousehold } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";
import { ui } from "../ui/styles";
import { whenItFalls, type DatedImportantDate, type ImportantDateForm } from "./core";
import { useImportantDates } from "./useImportantDates";

const KINDS: readonly ImportantDateKind[] = ["birthday", "anniversary", "custom"];
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

const emptyForm: ImportantDateForm = { kind: "birthday", title: "", month: undefined, day: "", year: "" };

const formFor = (importantDate: ImportantDateView): ImportantDateForm => ({
  kind: importantDate.kind,
  title: importantDate.title,
  month: importantDate.month,
  day: String(importantDate.day),
  year: importantDate.year === undefined ? "" : String(importantDate.year),
});

const DateForm = (props: {
  readonly initial: ImportantDateForm;
  readonly language: Language;
  readonly saveLabel: string;
  readonly busy: boolean;
  readonly onSave: (form: ImportantDateForm) => Promise<boolean>;
  readonly onCancel?: () => void;
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState(props.initial);
  const set = (changes: Partial<ImportantDateForm>) => setForm({ ...form, ...changes });

  const save = async () => {
    if ((await props.onSave(form)) && !props.onCancel) setForm(emptyForm);
  };

  return (
    <View style={styles.form}>
      <Text style={ui.label}>{t("importantDates.kind")}</Text>
      <Choices>
        {KINDS.map((kind) => (
          <Choice
            key={kind}
            label={t(`importantDates.kinds.${kind}`)}
            selected={form.kind === kind}
            onPress={() => set({ kind })}
          />
        ))}
      </Choices>
      <Text style={ui.label}>{t("importantDates.name")}</Text>
      <TextInput
        accessibilityLabel={t("importantDates.name")}
        accessibilityHint={t("importantDates.nameHint")}
        placeholder={t("importantDates.nameHint")}
        style={ui.input}
        value={form.title}
        onChangeText={(title) => set({ title })}
        maxLength={MAX_IMPORTANT_DATE_TITLE_LENGTH}
      />
      <Text style={ui.label}>{t("importantDates.month")}</Text>
      <Choices>
        {MONTHS.map((month) => (
          <Choice
            key={month}
            label={formatMonth(month, props.language)}
            selected={form.month === month}
            onPress={() => set({ month })}
          />
        ))}
      </Choices>
      <TextInput
        accessibilityLabel={t("importantDates.day")}
        placeholder={t("importantDates.day")}
        style={ui.input}
        value={form.day}
        onChangeText={(day) => set({ day })}
        keyboardType="number-pad"
        maxLength={2}
      />
      <TextInput
        accessibilityLabel={t("importantDates.year")}
        placeholder={t("importantDates.year")}
        style={ui.input}
        value={form.year}
        onChangeText={(year) => set({ year })}
        keyboardType="number-pad"
        maxLength={4}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: props.busy }}
        disabled={props.busy}
        onPress={save}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{props.saveLabel}</Text>
      </Pressable>
      {props.onCancel && (
        <Pressable accessibilityRole="button" onPress={props.onCancel} hitSlop={8}>
          <Text style={ui.link}>{t("importantDates.cancel")}</Text>
        </Pressable>
      )}
    </View>
  );
};

const DateRow = (props: {
  readonly dated: DatedImportantDate;
  readonly language: Language;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
}) => {
  const { importantDate, nextOn } = props.dated;
  const { t } = useTranslation();
  const named = { title: importantDate.title };

  return (
    <View style={styles.row}>
      <Text style={ui.body}>{importantDate.title}</Text>
      <Text style={ui.hint}>{whenItFalls(importantDate, props.language, t)}</Text>
      {nextOn === undefined && <Text style={styles.passed}>{t("importantDates.passed")}</Text>}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("importantDates.editLabel", named)}
          disabled={props.busy}
          onPress={props.onEdit}
          hitSlop={8}
        >
          <Text style={ui.link}>{t("importantDates.edit")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("importantDates.removeLabel", named)}
          disabled={props.busy}
          onPress={props.onRemove}
          hitSlop={8}
        >
          <Text style={ui.link}>{t("importantDates.remove")}</Text>
        </Pressable>
      </View>
    </View>
  );
};

export const ImportantDatesScreen = () => {
  const { t } = useTranslation();
  const { language } = useHousehold();
  const state = useImportantDates();
  const [editing, setEditing] = useState<ImportantDateView>();

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={ui.title}>
          {t("importantDates.title")}
        </Text>
        <Text style={ui.hint}>{t("importantDates.intro")}</Text>
        {editing ? (
          <DateForm
            key={editing.id}
            initial={formFor(editing)}
            language={language}
            saveLabel={t("importantDates.save")}
            busy={state.busy}
            onSave={async (form) => {
              const saved = await state.edit(editing.id, form);
              if (saved) setEditing(undefined);
              return saved;
            }}
            onCancel={() => setEditing(undefined)}
          />
        ) : (
          <DateForm
            initial={emptyForm}
            language={language}
            saveLabel={t("importantDates.add")}
            busy={state.busy}
            onSave={state.add}
          />
        )}
        {state.problem && (
          <Text accessibilityRole="alert" style={ui.error}>
            {t(state.problem, { max: MAX_IMPORTANT_DATE_TITLE_LENGTH })}
          </Text>
        )}
        {state.loadFailed && (
          <>
            <Text accessibilityRole="alert" style={ui.error}>
              {t("common.unreachable")}
            </Text>
            <Pressable accessibilityRole="button" onPress={state.load} style={ui.button}>
              <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
            </Pressable>
          </>
        )}
        {state.importantDates?.length === 0 && <Text style={ui.hint}>{t("importantDates.empty")}</Text>}
        {state.importantDates?.map((dated) => (
          <DateRow
            key={dated.importantDate.id}
            dated={dated}
            language={language}
            busy={state.busy}
            onEdit={() => setEditing(dated.importantDate)}
            onRemove={() => state.remove(dated.importantDate.id)}
          />
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  form: { gap: 10 },
  row: {
    gap: 6,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#ccc",
  },
  actions: { flexDirection: "row", gap: 20 },
  passed: { fontSize: 13, fontWeight: "600", color: "#666" },
});
