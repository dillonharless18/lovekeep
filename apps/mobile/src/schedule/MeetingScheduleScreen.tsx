import {
  formatDateTime,
  formatWeekday,
  WEEKDAYS,
  WeekOfMonth,
  type Language,
  type MeetingScheduleSaved,
  type OccurrenceChange,
  type Result,
  type UpcomingMeeting,
} from "@kin/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useDeps } from "../deps";
import { useHousehold, useSession } from "../session/SessionProvider";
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
  timeZoneForSetting,
  type ChangeOccurrenceError,
  type ScheduleFormValues,
  type ScheduleMessage,
  type ScheduleScreen,
  type SetMeetingScheduleError,
} from "./core";

const Choice = (props: { readonly label: string; readonly selected: boolean; readonly onPress: () => void }) => (
  <Pressable
    accessibilityRole="radio"
    accessibilityState={{ selected: props.selected }}
    accessibilityLabel={props.label}
    onPress={props.onPress}
    style={[styles.choice, props.selected && styles.chosen]}
  >
    <Text style={[styles.choiceLabel, props.selected && styles.chosenLabel]}>{props.label}</Text>
  </Pressable>
);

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
      <View style={styles.choices}>
        {CADENCE_CHOICES.map((cadence) => (
          <Choice
            key={cadence}
            label={t(`schedule.cadences.${cadence}`)}
            selected={values.cadence === cadence}
            onPress={() => set({ cadence })}
          />
        ))}
      </View>

      {values.cadence === "monthly" && (
        <>
          <Text style={ui.label}>{t("schedule.weekOfMonth")}</Text>
          <View style={styles.choices}>
            {WeekOfMonth.options.map((week) => (
              <Choice
                key={week}
                label={t(`schedule.weeks.${week}`)}
                selected={values.week === week}
                onPress={() => set({ week })}
              />
            ))}
          </View>
        </>
      )}

      <Text style={ui.label}>{t("schedule.weekday")}</Text>
      <View style={styles.choices}>
        {WEEKDAYS.map((weekday) => (
          <Choice
            key={weekday}
            label={formatWeekday(weekday, props.language)}
            selected={values.weekday === weekday}
            onPress={() => set({ weekday })}
          />
        ))}
      </View>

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

export const MeetingScheduleScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { language } = useHousehold();
  const { deviceTimeZone } = useDeps();
  const [loaded, setLoaded] = useState<ScheduleScreen | { readonly kind: "loading" }>({ kind: "loading" });
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ScheduleMessage | undefined>();

  const fetchSchedule = useCallback(() => call((api, token) => api.getMeetingSchedule(token)), [call]);

  useEffect(() => {
    fetchSchedule().then((result) => {
      const screen = screenAfterLoading(result);
      if (screen) setLoaded(screen);
    });
  }, [fetchSchedule]);

  const load = async () => {
    const screen = screenAfterLoading(await fetchSchedule());
    if (screen) setLoaded(screen);
  };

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
    const setting = settingFrom(values, timeZoneForSetting(schedule, deviceTimeZone()));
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
    <ScrollView style={ui.screen} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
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
          {schedule.upcoming.map((meeting) => {
            const when = formatDateTime(new Date(meeting.startsAt), { language, timeZone: schedule.timeZone });
            return (
              <View key={meeting.occurrence} style={styles.meeting}>
                <Text style={[ui.body, meeting.status === "skipped" && styles.skipped]}>{when}</Text>
                {meeting.status !== "scheduled" && (
                  <Text style={ui.hint}>{t(`schedule.${meeting.status}`)}</Text>
                )}
                {moving === meeting.occurrence ? (
                  <MoveForm
                    meeting={meeting}
                    busy={busy}
                    onMove={(date, time) => moveOne(meeting, date, time)}
                    onCancel={() => setMoving(undefined)}
                  />
                ) : (
                  <View style={styles.actions}>
                    {meeting.status === "scheduled" ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("schedule.skipLabel", { when })}
                          disabled={busy}
                          onPress={() => changeOne(meeting, { kind: "skip" })}
                        >
                          <Text style={ui.link}>{t("schedule.skip")}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t("schedule.moveLabel", { when })}
                          disabled={busy}
                          onPress={() => setMoving(meeting.occurrence)}
                        >
                          <Text style={ui.link}>{t("schedule.move")}</Text>
                        </Pressable>
                      </>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("schedule.putBackLabel", { when })}
                        disabled={busy}
                        onPress={() => changeOne(meeting, { kind: "as-scheduled" })}
                      >
                        <Text style={ui.link}>{t("schedule.putBack")}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </>
      )}

      {message && (
        <Text accessibilityRole={message.problem ? "alert" : "text"} style={message.problem ? ui.error : ui.hint}>
          {t(message.key)}
        </Text>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  form: { gap: 12 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { borderWidth: 1, borderColor: "#ccc", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chosen: { backgroundColor: "#222", borderColor: "#222" },
  choiceLabel: { fontSize: 15 },
  chosenLabel: { color: "#fff" },
  secondary: { alignItems: "center", paddingVertical: 8 },
  meeting: { gap: 4, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#ccc" },
  skipped: { textDecorationLine: "line-through", color: "#666" },
  actions: { flexDirection: "row", gap: 24 },
});
