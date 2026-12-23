import {
  DEFAULT_LEAD_TIME_DAYS,
  EARLIEST_IMPORTANT_DATE_YEAR,
  formatMonth,
  LATEST_IMPORTANT_DATE_YEAR,
  LEAD_TIMES_IN_DAYS,
  MAX_IMPORTANT_DATE_TITLE_LENGTH,
  type ImportantDateId,
  type ImportantDateKind,
  type ImportantDateView,
  type Language,
} from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Choice, Choices } from "../ui/Choice";
import { ListRow, RowActions } from "../ui/Rows";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { statusOf, whenItFalls, type DatedImportantDate, type ImportantDateForm, type ImportantDateProblem } from "./core";
import { useImportantDates, type ImportantDatesState } from "./useImportantDates";

const KINDS: readonly ImportantDateKind[] = ["birthday", "anniversary", "custom"];
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

const emptyForm: ImportantDateForm = {
  kind: "birthday",
  title: "",
  month: undefined,
  day: "",
  year: "",
  leadTimeDays: DEFAULT_LEAD_TIME_DAYS,
};

const formFor = (importantDate: ImportantDateView): ImportantDateForm => ({
  kind: importantDate.kind,
  title: importantDate.title,
  month: importantDate.month,
  day: String(importantDate.day),
  year: importantDate.year === undefined ? "" : String(importantDate.year),
  leadTimeDays: importantDate.leadTimeDays,
});

const DateForm = (props: {
  readonly initial: ImportantDateForm;
  readonly language: Language;
  readonly saveLabel: string;
  readonly busy: boolean;
  readonly clearAfterSave: boolean;
  readonly onSave: (form: ImportantDateForm) => Promise<boolean>;
  readonly onCancel?: () => void;
}) => {
  const { t } = useTranslation();
  const [form, setForm] = useState(props.initial);
  const set = (changes: Partial<ImportantDateForm>) => setForm({ ...form, ...changes });

  const save = async () => {
    if ((await props.onSave(form)) && props.clearAfterSave) setForm(emptyForm);
  };

  return (
    <Card>
      <Text variant="label">{t("importantDates.kind")}</Text>
      <Choices>
        {KINDS.map((kind) => (
          <Choice
            key={kind}
            label={t(`importantDates.kindChoices.${kind}`)}
            selected={form.kind === kind}
            onPress={() => set({ kind })}
          />
        ))}
      </Choices>
      <TextField
        label={t("importantDates.name")}
        accessibilityHint={t("importantDates.nameHint")}
        placeholder={t("importantDates.nameHint")}
        value={form.title}
        onChangeText={(title) => set({ title })}
        maxLength={MAX_IMPORTANT_DATE_TITLE_LENGTH}
      />
      <Text variant="label">{t("importantDates.month")}</Text>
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
      <TextField
        label={t("importantDates.day")}
        value={form.day}
        onChangeText={(day) => set({ day })}
        keyboardType="number-pad"
        maxLength={2}
      />
      <TextField
        label={t("importantDates.year")}
        accessibilityHint={t("importantDates.yearHint")}
        placeholder={t("importantDates.yearHint")}
        value={form.year}
        onChangeText={(year) => set({ year })}
        keyboardType="number-pad"
        maxLength={4}
      />
      <Text variant="label">{t("importantDates.leadTime")}</Text>
      <Text variant="small" tone="muted">
        {t("importantDates.leadTimeHint")}
      </Text>
      <Choices>
        {LEAD_TIMES_IN_DAYS.map((leadTimeDays) => (
          <Choice
            key={leadTimeDays}
            label={t(`importantDates.leadTimes.${leadTimeDays}`)}
            selected={form.leadTimeDays === leadTimeDays}
            onPress={() => set({ leadTimeDays })}
          />
        ))}
      </Choices>
      <Button label={props.saveLabel} disabled={props.busy} onPress={save} />
      {props.onCancel && (
        <Button
          variant="secondary"
          label={t("importantDates.cancel")}
          disabled={props.busy}
          onPress={props.onCancel}
        />
      )}
    </Card>
  );
};

const ProblemNotice = ({ problem }: { readonly problem: ImportantDateProblem }) => {
  const { t } = useTranslation();
  return (
    <Notice
      tone="error"
      message={t(problem, {
        max: MAX_IMPORTANT_DATE_TITLE_LENGTH,
        earliest: EARLIEST_IMPORTANT_DATE_YEAR,
        latest: LATEST_IMPORTANT_DATE_YEAR,
      })}
    />
  );
};

const DateRow = (props: {
  readonly dated: DatedImportantDate;
  readonly state: ImportantDatesState;
  readonly language: Language;
  readonly onEdit: () => void;
}) => {
  const { importantDate } = props.dated;
  const { today, busy, problem, problemAbout, clearProblem, remove } = props.state;
  const { t } = useTranslation();
  const [askingToDelete, setAskingToDelete] = useState(false);
  const context = t("importantDates.actionContext", { title: importantDate.title });
  const status = statusOf(props.dated, today, t);

  if (askingToDelete) {
    return (
      <DestructiveQuestion
        asks="delete-important-date"
        shape="tile"
        text={t("importantDates.removeQuestion", { title: importantDate.title })}
        problem={problem && problemAbout === importantDate.id && <ProblemNotice problem={problem} />}
        busy={busy}
        onKeep={() => {
          clearProblem();
          setAskingToDelete(false);
        }}
        onConfirm={() => remove(importantDate.id)}
      />
    );
  }

  return (
    <ListRow
      tone="highlight"
      title={importantDate.title}
      titleTestID="important-date-title"
      detail={whenItFalls(importantDate, props.language, t)}
      status={{ text: status.text, flagged: status.kind === "passed" }}
      actions={
        <RowActions
          context={context}
          busy={busy}
          actions={[
            { label: t("importantDates.edit"), onPress: props.onEdit },
            { label: t("importantDates.remove"), onPress: () => setAskingToDelete(true) },
          ]}
        />
      }
    />
  );
};

const DateEditor = (props: {
  readonly editing: ImportantDateView | undefined;
  readonly language: Language;
  readonly state: ImportantDatesState;
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const { editing, state } = props;
  if (!editing) {
    return (
      <DateForm
        initial={emptyForm}
        language={props.language}
        saveLabel={t("importantDates.add")}
        busy={state.busy}
        clearAfterSave
        onSave={state.add}
      />
    );
  }
  return (
    <DateForm
      key={editing.id}
      initial={formFor(editing)}
      language={props.language}
      saveLabel={t("importantDates.save")}
      busy={state.busy}
      clearAfterSave={false}
      onSave={async (form) => {
        const saved = await state.edit(editing.id, form);
        if (saved) props.onSaved();
        return saved;
      }}
      onCancel={props.onCancel}
    />
  );
};

const DateList = (props: {
  readonly state: ImportantDatesState;
  readonly language: Language;
  readonly onEdit: (id: ImportantDateId) => void;
}) => {
  const { t } = useTranslation();
  const { importantDates } = props.state;
  if (!importantDates) return null;
  if (importantDates.length === 0) return <Text tone="muted">{t("importantDates.empty")}</Text>;
  return importantDates.map((dated) => (
    <DateRow
      key={dated.importantDate.id}
      dated={dated}
      state={props.state}
      language={props.language}
      onEdit={() => props.onEdit(dated.importantDate.id)}
    />
  ));
};

export const ImportantDatesScreen = () => {
  const { t } = useTranslation();
  const { language } = useHousehold();
  const state = useImportantDates();
  const [editingId, setEditingId] = useState<ImportantDateId>();
  const editing = state.importantDates?.find(({ importantDate }) => importantDate.id === editingId)?.importantDate;

  const editOrAdd = (id: ImportantDateId | undefined) => {
    state.clearProblem();
    setEditingId(id);
  };

  return (
    <Screen>
      <Heading>{t("importantDates.title")}</Heading>
      <Text tone="muted">{t("importantDates.intro")}</Text>
      <DateEditor
        editing={editing}
        language={language}
        state={state}
        onSaved={() => setEditingId(undefined)}
        onCancel={() => editOrAdd(undefined)}
      />
      {state.problem && !state.problemAbout && <ProblemNotice problem={state.problem} />}
      {state.loadFailed && <UnreachableNotice onRetry={state.load} />}
      <DateList state={state} language={language} onEdit={editOrAdd} />
    </Screen>
  );
};
