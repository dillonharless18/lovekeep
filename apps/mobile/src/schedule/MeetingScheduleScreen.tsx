import {
  formatDateTime,
  formatWeekday,
  WEEKDAYS,
  WeekOfMonth,
  type Language,
  type MeetingScheduleSaved,
  type MeetingScheduleView,
  type OccurrenceChange,
  type Result,
  type UpcomingMeeting,
} from "@kin/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";
import { ui } from "../ui/styles";
import {
  afterScheduleChanged,
  cadenceDescription,
  CADENCE_CHOICES,
  formProblem,
  formValuesFor,
  moveFrom,
  screenAfterLoading,
  settingFrom,
  type ChangeOccurrenceError,
  type ScheduleFormValues,
  type ScheduleMessage,
  type ScheduleScreen,
  type SetMeetingScheduleError,
} from "./core";

const ScheduleForm = (props: {
  readonly language: Language;
  readonly initial: ScheduleFormValues;
  readonly saving: boolean;
  readonly onSave: (values: ScheduleFormValues) => void;
  readonly onCancel?: () => void;
}) => {
  const { t } = useTranslation();
  const [values, setValues] = useState(props.initial);
  const set = (change: Partial<ScheduleFormValues>) => setValues((current) => ({ ...current, ...change }));

  return (
    <View style={styles.form}>
      <Text style={ui.label}>{t("schedule.howOften")}</Text>
      <Choices>
        {CADENCE_CHOICES.map((cadence) => (
          <Choice
            key={cadence}
            label={t(`schedule.cadences.${cadence}`)}
            selected={values.cadence === cadence}
            onPress={() => set({ cadence })}
          />
        ))}
      </Choices>

      {values.cadence === "monthly" && (
        <>
          <Text style={ui.label}>{t("schedule.weekOfMonth")}</Text>
          <Choices>
            {WeekOfMonth.options.map((week) => (
              <Choice
                key={week}
                label={t(`schedule.weeks.${week}`)}
                selected={values.week === week}
                onPress={() => set({ week })}
              />
            ))}
          </Choices>
        </>
      )}

      <Text style={ui.label}>{t("schedule.weekday")}</Text>
      <Choices>
        {WEEKDAYS.map((weekday) => (
          <Choice
            key={weekday}
            label={formatWeekday(weekday, props.language)}
            selected={values.weekday === weekday}
            onPress={() => set({ weekday })}
          />
        ))}
      </Choices>

      <Text style={ui.label}>{t("schedule.time")}</Text>
      <TextInput
        accessibilityLabel={t("schedule.time")}
        style={ui.input}
        value={values.time}
        onChangeText={(time) => set({ time })}
        keyboardType="numbers-and-punctuation"
      />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: props.saving }}
        disabled={props.saving}
        onPress={() => props.onSave(values)}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{t("schedule.save")}</Text>
      </Pressable>
      {props.onCancel && (
        <Pressable accessibilityRole="button" onPress={props.onCancel} style={styles.secondary}>
          <Text style={ui.link}>{t("schedule.cancel")}</Text>
        </Pressable>
      )}
    </View>
  );
};

const MoveForm = (props: {
  readonly meeting: UpcomingMeeting;
  readonly busy: boolean;
  readonly onMove: (date: string, time: string) => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const [date, setDate] = useState(props.meeting.date);
  const [time, setTime] = useState(props.meeting.time);

  return (
    <View style={styles.form}>
      <TextInput
        accessibilityLabel={t("schedule.moveDate")}
        placeholder={t("schedule.moveDate")}
        style={ui.input}
        value={date}
        onChangeText={setDate}
        keyboardType="numbers-and-punctuation"
      />
      <TextInput
        accessibilityLabel={t("schedule.moveTime")}
        placeholder={t("schedule.moveTime")}
        style={ui.input}
        value={time}
        onChangeText={setTime}
        keyboardType="numbers-and-punctuation"
      />
      <Pressable
        accessibilityRole="button"
        disabled={props.busy}
        onPress={() => props.onMove(date, time)}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{t("schedule.saveMove")}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={props.onCancel} style={styles.secondary}>
        <Text style={ui.link}>{t("schedule.cancel")}</Text>
      </Pressable>
    </View>
  );
};

const MeetingActions = (props: {
  readonly meeting: UpcomingMeeting;
  readonly when: string;
  readonly busy: boolean;
  readonly onChange: (change: OccurrenceChange) => void;
  readonly onStartMove: () => void;
}) => {
  const { t } = useTranslation();
  if (props.meeting.status !== "scheduled") {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("schedule.putBackLabel", { when: props.when })}
        disabled={props.busy}
        onPress={() => props.onChange({ kind: "as-scheduled" })}
      >
        <Text style={ui.link}>{t("schedule.putBack")}</Text>
      </Pressable>
    );
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("schedule.skipLabel", { when: props.when })}
        disabled={props.busy}
        onPress={() => props.onChange({ kind: "skip" })}
      >
        <Text style={ui.link}>{t("schedule.skip")}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("schedule.moveLabel", { when: props.when })}
        disabled={props.busy}
        onPress={props.onStartMove}
      >
        <Text style={ui.link}>{t("schedule.move")}</Text>
      </Pressable>
    </>
  );
};

const UpcomingMeetingRow = (props: {
  readonly meeting: UpcomingMeeting;
  readonly language: Language;
  readonly timeZone: MeetingScheduleView["timeZone"];
  readonly busy: boolean;
  readonly moving: boolean;
  readonly onChange: (change: OccurrenceChange) => void;
  readonly onMove: (date: string, time: string) => void;
  readonly onStartMove: () => void;
  readonly onCancelMove: () => void;
}) => {
  const { t } = useTranslation();
  const { meeting, busy } = props;
  const when = formatDateTime(new Date(meeting.startsAt), { language: props.language, timeZone: props.timeZone });
  return (
    <View style={ui.listRow}>
      <Text style={[ui.body, meeting.status === "skipped" && styles.skipped]}>{when}</Text>
      {meeting.status !== "scheduled" && <Text style={ui.hint}>{t(`schedule.${meeting.status}`)}</Text>}
      {props.moving ? (
        <MoveForm meeting={meeting} busy={busy} onMove={props.onMove} onCancel={props.onCancelMove} />
      ) : (
        <View style={styles.actions}>
          <MeetingActions
            meeting={meeting}
            when={when}
            busy={busy}
            onChange={props.onChange}
            onStartMove={props.onStartMove}
          />
        </View>
      )}
    </View>
  );
};

const ScheduleNotice = ({ message }: { readonly message: ScheduleMessage }) => {
  const { t } = useTranslation();
  return (
    <Text accessibilityRole={message.problem ? "alert" : "text"} style={message.problem ? ui.error : ui.hint}>
      {t(message.key)}
    </Text>
  );
};

export const MeetingScheduleScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { language } = useHousehold();
  const [loaded, setLoaded] = useState<ScheduleScreen | { readonly kind: "loading" }>({ kind: "loading" });
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ScheduleMessage | undefined>();

  const fetchSchedule = useCallback(() => call((api, token) => api.getMeetingSchedule(token)), [call]);

  const show = useCallback((result: Parameters<typeof screenAfterLoading>[0]) => {
    const screen = screenAfterLoading(result);
    if (screen) setLoaded(screen);
  }, []);

  useEffect(() => {
    fetchSchedule().then(show);
  }, [fetchSchedule, show]);

  const load = async () => show(await fetchSchedule());

  const change = async (
    request: () => Promise<Result<MeetingScheduleSaved, SetMeetingScheduleError | ChangeOccurrenceError>>,
  ) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const after = afterScheduleChanged(await request());
      if (after.schedule) {
        setLoaded({ kind: "loaded", schedule: after.schedule });
        setEditing(false);
        setMoving(undefined);
      }
      setMessage(after.message);
    } finally {
      setBusy(false);
    }
  };

  const schedule = loaded.kind === "loaded" ? loaded.schedule : undefined;

  const save = (values: ScheduleFormValues) => {
    const setting = settingFrom(values);
    if (!setting.ok) {
      setMessage(formProblem(setting.error));
      return;
    }
    return change(() => call((api, token) => api.setMeetingSchedule(token, setting.value)));
  };

  const changeOne = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    change(() => call((api, token) => api.changeOccurrence(token, meeting.occurrence, occurrenceChange)));

  const moveOne = (meeting: UpcomingMeeting, date: string, time: string) => {
    const move = moveFrom(date, time);
    if (!move.ok) {
      setMessage(formProblem(move.error));
      return;
    }
    return changeOne(meeting, move.value);
  };

  if (loaded.kind === "loading") return null;

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={ui.title}>
          {t("schedule.title")}
        </Text>

        {loaded.kind === "unreachable" ? (
          <>
            <Text style={ui.body}>{t("common.unreachable")}</Text>
            <Pressable accessibilityRole="button" onPress={load} style={ui.button}>
              <Text style={ui.buttonLabel}>{t("common.retry")}</Text>
            </Pressable>
          </>
        ) : !schedule || editing ? (
          <>
            {!schedule && <Text style={ui.body}>{t("schedule.intro")}</Text>}
            <ScheduleForm
              language={language}
              initial={formValuesFor(schedule)}
              saving={busy}
              onSave={save}
              {...(schedule ? { onCancel: () => setEditing(false) } : {})}
            />
          </>
        ) : (
          <>
            <Text style={ui.heading}>{cadenceDescription(schedule, language, t)}</Text>
            <Text style={ui.hint}>{t("schedule.timeZone", { timeZone: schedule.timeZone })}</Text>
            <Pressable accessibilityRole="button" onPress={() => setEditing(true)}>
              <Text style={ui.link}>{t("schedule.change")}</Text>
            </Pressable>

            <Text accessibilityRole="header" style={ui.heading}>
              {t("schedule.upcoming")}
            </Text>
            {schedule.upcoming.map((meeting) => (
              <UpcomingMeetingRow
                key={meeting.occurrence}
                meeting={meeting}
                language={language}
                timeZone={schedule.timeZone}
                busy={busy}
                moving={moving === meeting.occurrence}
                onChange={(occurrenceChange) => changeOne(meeting, occurrenceChange)}
                onMove={(date, time) => moveOne(meeting, date, time)}
                onStartMove={() => setMoving(meeting.occurrence)}
                onCancelMove={() => setMoving(undefined)}
              />
            ))}
          </>
        )}

        {message && <ScheduleNotice message={message} />}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  form: { gap: 12 },
  secondary: { alignItems: "center", paddingVertical: 8 },
  skipped: { textDecorationLine: "line-through", color: "#666" },
  actions: { flexDirection: "row", gap: 24 },
});
