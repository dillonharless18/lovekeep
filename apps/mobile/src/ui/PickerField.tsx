import {
  formatLocalTime,
  formatWeekdayDayAndYear,
  type Language,
  type LocalDate,
  type LocalTime,
  type TimeZone,
} from "@kin/shared";
import { View } from "react-native";
import { dayPicked, dayToPicker, TIME_PICKER_ZONE, timePicked, timeToPicker } from "./core";
import { fieldBoxOf } from "./fieldBox";
import type { PhonePickerRequest } from "./phone-picker";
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

export const DateField = (props: {
  readonly label: string;
  readonly date: LocalDate;
  readonly timeZone: TimeZone;
  readonly language: Language;
  readonly onPick: (date: LocalDate) => void;
}) => (
  <PickerField
    shown={formatWeekdayDayAndYear(props.date, props.language)}
    request={{
      label: props.label,
      mode: "date",
      value: dayToPicker(props.date, props.timeZone),
      timeZone: props.timeZone,
      onPick: (picked) => props.onPick(dayPicked(picked, props.timeZone)),
    }}
  />
);
