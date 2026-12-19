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
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Choice, Choices } from "../ui/Choice";
import { ListRow, Row } from "../ui/Rows";
import { Card, Chip, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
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
  type ScheduleFormProblem,
  type ScheduleFormValues,
  type ScheduleLoadResult,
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
    <Card>
      <Text variant="label">{t("schedule.howOften")}</Text>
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
          <Text variant="label">{t("schedule.weekOfMonth")}</Text>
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

      <Text variant="label">{t("schedule.weekday")}</Text>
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

      <TextField
        label={t("schedule.time")}
        value={values.time}
        onChangeText={(time) => set({ time })}
        keyboardType="numbers-and-punctuation"
      />

      <Button label={t("schedule.save")} disabled={props.saving} onPress={() => props.onSave(values)} />
      {props.onCancel && <Button variant="secondary" label={t("schedule.cancel")} onPress={props.onCancel} />}
    </Card>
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
    <>
      <TextField
        label={t("schedule.moveDate")}
        value={date}
        onChangeText={setDate}
        keyboardType="numbers-and-punctuation"
      />
      <TextField
        label={t("schedule.moveTime")}
        value={time}
        onChangeText={setTime}
        keyboardType="numbers-and-punctuation"
      />
      <Row wrap>
        <Button label={t("schedule.saveMove")} disabled={props.busy} onPress={() => props.onMove(date, time)} />
        <Button variant="secondary" label={t("schedule.cancel")} onPress={props.onCancel} />
      </Row>
    </>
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
  const context = t("schedule.meetingContext", { when: props.when });
  if (props.meeting.status !== "scheduled") {
    return (
      <Button
        variant="secondary"
        label={t("schedule.putBack")}
        context={context}
        disabled={props.busy}
        onPress={() => props.onChange({ kind: "as-scheduled" })}
      />
    );
  }
  return (
    <Row wrap>
      <Button
        variant="secondary"
        label={t("schedule.skip")}
        context={context}
        disabled={props.busy}
        onPress={() => props.onChange({ kind: "skip" })}
      />
      <Button
        variant="secondary"
        label={t("schedule.move")}
        context={context}
        disabled={props.busy}
        onPress={props.onStartMove}
      />
    </Row>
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
    <ListRow
      title={when}
      trailing={meeting.status !== "scheduled" && <Chip label={t(`schedule.${meeting.status}`)} />}
      actions={
        props.moving ? (
          <MoveForm meeting={meeting} busy={busy} onMove={props.onMove} onCancel={props.onCancelMove} />
        ) : (
          <MeetingActions
            meeting={meeting}
            when={when}
            busy={busy}
            onChange={props.onChange}
            onStartMove={props.onStartMove}
          />
        )
      }
    />
  );
};

const ScheduleNotice = ({ message }: { readonly message: ScheduleMessage }) => {
  const { t } = useTranslation();
  return <Notice tone={message.problem ? "error" : "info"} message={t(message.key)} />;
};

const ScheduleEditor = (props: {
  readonly schedule: MeetingScheduleView | undefined;
  readonly language: Language;
  readonly busy: boolean;
  readonly onSave: (values: ScheduleFormValues) => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      {!props.schedule && <Text>{t("schedule.intro")}</Text>}
      <ScheduleForm
        language={props.language}
        initial={formValuesFor(props.schedule)}
        saving={props.busy}
        onSave={props.onSave}
        {...(props.schedule ? { onCancel: props.onCancel } : {})}
      />
    </>
  );
};

const ScheduleOverview = (props: {
  readonly schedule: MeetingScheduleView;
  readonly language: Language;
  readonly busy: boolean;
  readonly moving: UpcomingMeeting["occurrence"] | undefined;
  readonly onEdit: () => void;
  readonly onChange: (meeting: UpcomingMeeting, change: OccurrenceChange) => void;
  readonly onMove: (meeting: UpcomingMeeting, date: string, time: string) => void;
  readonly onMoving: (occurrence: UpcomingMeeting["occurrence"] | undefined) => void;
}) => {
  const { t } = useTranslation();
  const { schedule, language } = props;
  return (
    <>
      <Card>
        <Text variant="bodyStrong">{cadenceDescription(schedule, language, t)}</Text>
        <Text variant="small" tone="muted">
          {t("schedule.timeZone", { timeZone: schedule.timeZone })}
        </Text>
        <Button variant="secondary" label={t("schedule.change")} onPress={props.onEdit} />
      </Card>

      <Heading level="heading">{t("schedule.upcoming")}</Heading>
      {schedule.upcoming.map((meeting) => (
        <UpcomingMeetingRow
          key={meeting.occurrence}
          meeting={meeting}
          language={language}
          timeZone={schedule.timeZone}
          busy={props.busy}
          moving={props.moving === meeting.occurrence}
          onChange={(occurrenceChange) => props.onChange(meeting, occurrenceChange)}
          onMove={(date, time) => props.onMove(meeting, date, time)}
          onStartMove={() => props.onMoving(meeting.occurrence)}
          onCancelMove={() => props.onMoving(undefined)}
        />
      ))}
    </>
  );
};

type ScheduleChange = Promise<Result<MeetingScheduleSaved, SetMeetingScheduleError | ChangeOccurrenceError>>;

export const MeetingScheduleScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { language } = useHousehold();
  const [loaded, setLoaded] = useState<ScheduleScreen | { readonly kind: "loading" }>({ kind: "loading" });
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<UpcomingMeeting["occurrence"] | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ScheduleMessage | undefined>();

  const fetchSchedule = useCallback(() => call((api, token) => api.getMeetingSchedule(token)), [call]);

  const applyLoadResult = useCallback((result: ScheduleLoadResult) => {
    const screen = screenAfterLoading(result);
    if (screen) setLoaded(screen);
  }, []);

  useEffect(() => {
    fetchSchedule().then(applyLoadResult);
  }, [fetchSchedule, applyLoadResult]);

  const load = async () => applyLoadResult(await fetchSchedule());

  const change = async (request: () => ScheduleChange) => {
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

  const changeWhenValid = <Value,>(
    parsed: Result<Value, ScheduleFormProblem>,
    request: (value: Value) => ScheduleChange,
  ) => {
    if (!parsed.ok) {
      setMessage(formProblem(parsed.error));
      return;
    }
    return change(() => request(parsed.value));
  };

  const changeOccurrence = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    call((api, token) => api.changeOccurrence(token, meeting.occurrence, occurrenceChange));

  const save = (values: ScheduleFormValues) =>
    changeWhenValid(settingFrom(values), (setting) => call((api, token) => api.setMeetingSchedule(token, setting)));

  const changeOne = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    change(() => changeOccurrence(meeting, occurrenceChange));

  const moveOne = (meeting: UpcomingMeeting, date: string, time: string) =>
    changeWhenValid(moveFrom(date, time), (move) => changeOccurrence(meeting, move));

  if (loaded.kind === "loading") return null;

  return (
    <Screen>
      <Heading>{t("schedule.title")}</Heading>

      {loaded.kind === "unreachable" ? (
        <UnreachableNotice onRetry={load} />
      ) : !loaded.schedule || editing ? (
        <ScheduleEditor
          schedule={loaded.schedule}
          language={language}
          busy={busy}
          onSave={save}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <ScheduleOverview
          schedule={loaded.schedule}
          language={language}
          busy={busy}
          moving={moving}
          onEdit={() => setEditing(true)}
          onChange={changeOne}
          onMove={moveOne}
          onMoving={setMoving}
        />
      )}

      {message && <ScheduleNotice message={message} />}
    </Screen>
  );
};
