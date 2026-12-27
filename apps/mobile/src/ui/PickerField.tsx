import {
  formatLocalTime,
  formatWeekdayDayAndYear,
  type Language,
  type LocalDate,
  type LocalTime,
  type TimeZone,
} from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button } from "./Button";
import { dayPicked, dayToPicker, TIME_PICKER_ZONE, timePicked, timeToPicker } from "./core";
import { fieldBoxOf } from "./fieldBox";
import type { PhonePickerRequest } from "./phone-picker";
import { Row, Stack } from "./Rows";
import { Tappable } from "./Tappable";
import { Text } from "./Text";
import { useTheme } from "./ThemeProvider";
import { spacing } from "./tokens";
import { usePhonePicker } from "./usePhonePicker";

const PickerField = (props: { readonly shown: string; readonly request: PhonePickerRequest }) => {
  const theme = useTheme();
  const { shown, request } = props;
  const { toggle, expanded, panel } = usePhonePicker(request);
  return (
    <View style={{ gap: spacing.xs }}>
      <Text variant="label">{request.label}</Text>
      <Tappable
        accessibilityRole="button"
        accessibilityLabel={request.label}
        accessibilityValue={{ text: shown }}
        accessibilityState={expanded === undefined ? {} : { expanded }}
        onPress={toggle}
        style={fieldBoxOf(theme, false)}
      >
        <Text>{shown}</Text>
      </Tappable>
      {panel}
    </View>
  );
};

export const TimeField = (props: {
  readonly label: string;
  readonly time: LocalTime;
  readonly language: Language;
  readonly onPick: (time: LocalTime) => void;
}) => (
  <PickerField
    shown={formatLocalTime(props.time, props.language)}
    request={{
      label: props.label,
      mode: "time",
      value: timeToPicker(props.time),
      timeZone: TIME_PICKER_ZONE,
      onPick: (picked) => props.onPick(timePicked(picked)),
    }}
  />
);

type DateFieldProps = {
  readonly label: string;
  readonly timeZone: TimeZone;
  readonly language: Language;
};

const requestForDay = (
  { label, timeZone }: DateFieldProps,
  opensOn: LocalDate,
  onPick: (date: LocalDate) => void,
): PhonePickerRequest => ({
  label,
  mode: "date",
  value: dayToPicker(opensOn, timeZone),
  timeZone,
  onPick: (picked) => onPick(dayPicked(picked, timeZone)),
});

export const DateField = (
  props: DateFieldProps & { readonly date: LocalDate; readonly onPick: (date: LocalDate) => void },
) => (
  <PickerField
    shown={formatWeekdayDayAndYear(props.date, props.language)}
    request={requestForDay(props, props.date, props.onPick)}
  />
);

export const OptionalDateField = (
  props: DateFieldProps & {
    readonly date: LocalDate | null;
    readonly today: LocalDate;
    readonly onPick: (date: LocalDate | null) => void;
  },
) => {
  const { t } = useTranslation();
  const [timesCleared, setTimesCleared] = useState(0);
  const { label, date } = props;
  const clear = () => {
    setTimesCleared(timesCleared + 1);
    props.onPick(null);
  };
  return (
    <Stack gap="sm">
      <PickerField
        key={timesCleared}
        shown={date === null ? t("common.noDate") : formatWeekdayDayAndYear(date, props.language)}
        request={requestForDay(props, date ?? props.today, props.onPick)}
      />
      {date !== null && (
        <Row>
          <Button variant="secondary" label={t("common.clear")} context={label} onPress={clear} />
        </Row>
      )}
    </Stack>
  );
};
