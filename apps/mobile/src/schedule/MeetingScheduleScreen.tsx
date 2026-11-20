import {
  formatDateTime,
  formatWeekday,
  WEEKDAYS,
  WeekOfMonth,
  type Language,
  type MeetingScheduleSaved,
  type OccurrenceChange,
  type MeetingScheduleView,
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
  cadenceDescription,
  formValuesFor,
  inviteNotice,
  moveFrom,
  occurrenceProblem,
  REPEATS,
  settingFrom,
  type ChangeOccurrenceError,
  type LoadMeetingScheduleError,
  type ScheduleFormValues,
} from "./core";

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "loaded"; readonly schedule: MeetingScheduleView | undefined };

// A message under the schedule: how the invites went, or what went wrong.
type Message = { readonly key: string; readonly problem: boolean };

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
      <Text style={ui.label}>{t("schedule.repeat")}</Text>
      <View style={styles.choices}>
        {REPEATS.map((repeat) => (
          <Choice
            key={repeat}
            label={t(`schedule.repeats.${repeat}`)}
            selected={values.repeat === repeat}
            onPress={() => set({ repeat })}
          />
        ))}
      </View>

      {values.repeat === "monthly" && (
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

// The Household's Meeting Schedule: set it or change it, and skip, move or
// put back single Meetings. Every change updates the calendar invite.
export const MeetingScheduleScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { language } = useHousehold();
  const { deviceTimeZone } = useDeps();
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | undefined>();

  // Losing the session or the Household is the session's to handle.
  const show = (result: Result<MeetingScheduleView, LoadMeetingScheduleError>) => {
    if (result.ok) setLoaded({ kind: "loaded", schedule: result.value });
    else if (result.error === "no-meeting-schedule") setLoaded({ kind: "loaded", schedule: undefined });
    else if (result.error === "unreachable") setLoaded({ kind: "unreachable" });
  };

  const fetchSchedule = useCallback(() => call((api, token) => api.getMeetingSchedule(token)), [call]);

  useEffect(() => {
    fetchSchedule().then(show);
  }, [fetchSchedule]);

  const load = async () => show(await fetchSchedule());

  // Runs a change and shows how it went.
  const change = async <E extends string>(
    request: () => Promise<Result<MeetingScheduleSaved, E>>,
    problemFor: (error: E) => string | undefined,
  ) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await request();
      if (result.ok) {
        setLoaded({ kind: "loaded", schedule: result.value.schedule });
        setEditing(false);
        setMoving(undefined);
        const notice = inviteNotice(result.value.invites);
        setMessage({ key: notice, problem: result.value.invites === "not-sent" });
        return;
      }
      const problem = problemFor(result.error);
      if (problem) setMessage({ key: problem, problem: true });
    } finally {
      setBusy(false);
    }
  };

  const schedule = loaded.kind === "loaded" ? loaded.schedule : undefined;

  const save = (values: ScheduleFormValues) => {
    // A changed schedule stays in its time zone; a new one takes the phone's.
    const setting = settingFrom(values, schedule?.timeZone ?? deviceTimeZone());
    if (!setting.ok) {
      setMessage({ key: setting.error, problem: true });
      return;
    }
    return change(
      () => call((api, token) => api.setMeetingSchedule(token, setting.value)),
      (error) => (error === "unreachable" ? "common.unreachable" : undefined),
    );
  };

  const changeOne = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    change(
      () => call((api, token) => api.changeOccurrence(token, meeting.occurrence, occurrenceChange)),
      // The session has already handled a lost session or Household.
      (error: ChangeOccurrenceError) =>
        error === "signed-out" || error === "household-not-set-up" ? undefined : occurrenceProblem(error),
    );

  const moveOne = (meeting: UpcomingMeeting, date: string, time: string) => {
    const move = moveFrom(date, time);
    if (!move.ok) {
      setMessage({ key: move.error, problem: true });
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
                          accessibilityLabel={`${t("schedule.skip")} ${when}`}
                          disabled={busy}
                          onPress={() => changeOne(meeting, { kind: "skip" })}
                        >
                          <Text style={ui.link}>{t("schedule.skip")}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${t("schedule.move")} ${when}`}
                          disabled={busy}
                          onPress={() => setMoving(meeting.occurrence)}
                        >
                          <Text style={ui.link}>{t("schedule.move")}</Text>
                        </Pressable>
                      </>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${t("schedule.putBack")} ${when}`}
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
