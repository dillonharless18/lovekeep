import {
  formatDateTime,
  formatWeekday,
  WEEKDAYS,
  WeekOfMonth,
  type Language,
  type LocalDate,
  type LocalTime,
  type MeetingScheduleSaved,
  type MeetingScheduleView,
  type OccurrenceChange,
  type Result,
  type TimeZone,
  type UpcomingMeeting,
} from "@lovekeep/shared";
import { router } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { youAndPartner } from "../household/core";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Choice, Choices } from "../ui/Choice";
import { DateField, TimeField } from "../ui/PickerField";
import { ListRow, Row, RowActions, Stack } from "../ui/Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import {
  afterScheduleChanged,
  cadenceDescription,
  CADENCE_CHOICES,
  formValuesFor,
  inviteRecipientsOf,
  meetingShowingMessage,
  messageNow,
  screenAfterLoading,
  settingFrom,
  type ChangeOccurrenceError,
  type InviteRecipients,
  type ScheduleFormValues,
  type ScheduleMessage,
  type ShownScheduleMessage,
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

      <TimeField
        label={t("schedule.time")}
        time={values.time}
        language={props.language}
        onPick={(time) => set({ time })}
      />

      <Button label={t("schedule.save")} disabled={props.saving} onPress={() => props.onSave(values)} />
      {props.onCancel && <Button variant="secondary" label={t("schedule.cancel")} onPress={props.onCancel} />}
    </Card>
  );
};

const MoveForm = (props: {
  readonly meeting: UpcomingMeeting;
  readonly language: Language;
  readonly timeZone: TimeZone;
  readonly busy: boolean;
  readonly onMove: (date: LocalDate, time: LocalTime) => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  const [date, setDate] = useState(props.meeting.date);
  const [time, setTime] = useState(props.meeting.time);

  return (
    <>
      <DateField
        label={t("schedule.moveDate")}
        date={date}
        timeZone={props.timeZone}
        language={props.language}
        onPick={setDate}
      />
      <TimeField label={t("schedule.moveTime")} time={time} language={props.language} onPick={setTime} />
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
    <RowActions
      context={context}
      busy={props.busy}
      actions={[
        { label: t("schedule.skip"), onPress: () => props.onChange({ kind: "skip" }) },
        { label: t("schedule.move"), onPress: props.onStartMove },
      ]}
    />
  );
};

const UpcomingMeetingRow = (props: {
  readonly meeting: UpcomingMeeting;
  readonly language: Language;
  readonly timeZone: TimeZone;
  readonly busy: boolean;
  readonly moving: boolean;
  readonly onChange: (change: OccurrenceChange) => void;
  readonly onMove: (date: LocalDate, time: LocalTime) => void;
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
          <MoveForm
            meeting={meeting}
            language={props.language}
            timeZone={props.timeZone}
            busy={busy}
            onMove={props.onMove}
            onCancel={props.onCancelMove}
          />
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

const ScheduleNotice = (props: { readonly message: ShownScheduleMessage; readonly partner: string }) => {
  const { t } = useTranslation();
  const { key, problem, offersEmails } = props.message;
  return (
    <Stack>
      <Notice tone={problem ? "error" : "info"} message={t(key, { partner: props.partner })} />
      {offersEmails && <Button label={t("schedule.addEmails")} onPress={() => router.push("/household")} />}
    </Stack>
  );
};

const ScheduleEditor = (props: {
  readonly schedule: MeetingScheduleView | undefined;
  readonly language: Language;
  readonly busy: boolean;
  readonly recipients: InviteRecipients;
  readonly partner: string;
  readonly notice: ReactNode;
  readonly onSave: (values: ScheduleFormValues) => void;
  readonly onCancel: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      {!props.schedule && <Text>{t(`schedule.intro.${props.recipients}`, { partner: props.partner })}</Text>}
      <ScheduleForm
        language={props.language}
        initial={formValuesFor(props.schedule)}
        saving={props.busy}
        onSave={props.onSave}
        {...(props.schedule ? { onCancel: props.onCancel } : {})}
      />
      {props.notice}
    </>
  );
};

const ScheduleOverview = (props: {
  readonly schedule: MeetingScheduleView;
  readonly language: Language;
  readonly busy: boolean;
  readonly moving: UpcomingMeeting["occurrence"] | undefined;
  readonly notice: ReactNode;
  readonly noticeBeside: UpcomingMeeting["occurrence"] | undefined;
  readonly onNoticePlaced: (scrollTo: number) => void;
  readonly onEdit: () => void;
  readonly onChange: (meeting: UpcomingMeeting, change: OccurrenceChange) => void;
  readonly onMove: (meeting: UpcomingMeeting, date: LocalDate, time: LocalTime) => void;
  readonly onStartMove: (meeting: UpcomingMeeting) => void;
  readonly onCancelMove: () => void;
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
      {props.notice && !props.noticeBeside && (
        <ScrollAnchor onPlaced={() => props.onNoticePlaced(0)}>{props.notice}</ScrollAnchor>
      )}

      <Heading level="heading">{t("schedule.upcoming")}</Heading>
      {schedule.upcoming.map((meeting) => {
        const showsNotice = props.noticeBeside === meeting.occurrence;
        return (
          <ScrollAnchor key={meeting.occurrence} onPlaced={(y) => showsNotice && props.onNoticePlaced(y)}>
            <Stack>
              <UpcomingMeetingRow
                meeting={meeting}
                language={language}
                timeZone={schedule.timeZone}
                busy={props.busy}
                moving={props.moving === meeting.occurrence}
                onChange={(occurrenceChange) => props.onChange(meeting, occurrenceChange)}
                onMove={(date, time) => props.onMove(meeting, date, time)}
                onStartMove={() => props.onStartMove(meeting)}
                onCancelMove={props.onCancelMove}
              />
              {showsNotice && props.notice}
            </Stack>
          </ScrollAnchor>
        );
      })}
    </>
  );
};

type ScheduleOutcome = {
  readonly message: ScheduleMessage;
  readonly occurrence: UpcomingMeeting["occurrence"] | undefined;
};

type PendingScheduleChange = Promise<Result<MeetingScheduleSaved, SetMeetingScheduleError | ChangeOccurrenceError>>;

export const MeetingScheduleScreen = () => {
  const { t } = useTranslation();
  const { call, recheck } = useSession();
  useRefreshOnReturn(recheck, "loads");
  const household = useHousehold();
  const { language } = household;
  const members = youAndPartner(household);
  const recipients = inviteRecipientsOf(members);
  const partner = members.partner.name;
  const scroll = useRef<ScrollViewInstance>(null);
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<UpcomingMeeting["occurrence"] | undefined>();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ScheduleOutcome | undefined>();
  const outcomeUnseen = useRef(false);

  const fetchSchedule = useCallback(() => call((api, token) => api.getMeetingSchedule(token)), [call]);
  const { loaded, load, setLoaded } = useLoadedScreen(fetchSchedule, screenAfterLoading);

  const showForm = (shown: boolean) => {
    setEditing(shown);
    setOutcome(undefined);
  };

  const scrollToNewOutcome = (y: number) => {
    if (!outcomeUnseen.current) return;
    outcomeUnseen.current = false;
    scroll.current?.scrollTo({ y, animated: true });
  };

  const change = async (request: () => PendingScheduleChange, occurrence?: UpcomingMeeting["occurrence"]) => {
    setBusy(true);
    setOutcome(undefined);
    try {
      const after = afterScheduleChanged(await request(), members);
      if (after.schedule) {
        setLoaded({ kind: "loaded", schedule: after.schedule });
        setEditing(false);
        setMoving(undefined);
      }
      const formStaysOpen = !after.schedule && (editing || moving === occurrence);
      outcomeUnseen.current = !formStaysOpen;
      setOutcome(after.message && { message: after.message, occurrence });
    } finally {
      setBusy(false);
    }
  };

  const changeOccurrence = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    call((api, token) => api.changeOccurrence(token, meeting.occurrence, occurrenceChange));

  const save = (values: ScheduleFormValues) =>
    change(() => call((api, token) => api.setMeetingSchedule(token, settingFrom(values))));

  const changeOne = (meeting: UpcomingMeeting, occurrenceChange: OccurrenceChange) =>
    change(() => changeOccurrence(meeting, occurrenceChange), meeting.occurrence);

  const moveOne = (meeting: UpcomingMeeting, date: LocalDate, time: LocalTime) =>
    changeOne(meeting, { kind: "move", date, time });

  if (loaded.kind === "loading") return <Screen />;

  const notice = outcome && <ScheduleNotice message={messageNow(outcome.message, recipients)} partner={partner} />;

  return (
    <Screen ref={scroll}>
      <Heading>{t("schedule.title")}</Heading>

      {loaded.kind === "unreachable" ? (
        <UnreachableNotice onRetry={load} />
      ) : !loaded.schedule || editing ? (
        <ScheduleEditor
          schedule={loaded.schedule}
          language={language}
          busy={busy}
          recipients={recipients}
          partner={partner}
          notice={notice}
          onSave={save}
          onCancel={() => showForm(false)}
        />
      ) : (
        <ScheduleOverview
          schedule={loaded.schedule}
          language={language}
          busy={busy}
          moving={moving}
          notice={notice}
          noticeBeside={meetingShowingMessage(outcome?.occurrence, loaded.schedule.upcoming)}
          onNoticePlaced={scrollToNewOutcome}
          onEdit={() => showForm(true)}
          onChange={changeOne}
          onMove={moveOne}
          onStartMove={(meeting) => setMoving(meeting.occurrence)}
          onCancelMove={() => setMoving(undefined)}
        />
      )}
    </Screen>
  );
};
