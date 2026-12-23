import DateTimePicker from "@react-native-community/datetimepicker";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import type { PhonePicker, PhonePickerRequest } from "./phone-picker";
import { useTheme } from "./ThemeProvider";

const DISPLAYS = { date: "inline", time: "spinner" } as const;

export const usePhonePicker = ({ label, mode, value, timeZone, onPick }: PhonePickerRequest): PhonePicker => {
  const { t } = useTranslation();
  const { scheme } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const toggle = () => setExpanded(!expanded);
  const takeWhatItShows = () => {
    onPick(value);
    setExpanded(false);
  };
  return {
    toggle,
    expanded,
    panel: expanded && (
      <>
        <DateTimePicker
          testID={`${label} picker`}
          mode={mode}
          display={DISPLAYS[mode]}
          value={value}
          timeZoneName={timeZone}
          themeVariant={scheme}
          onValueChange={(_, picked) => onPick(picked)}
          style={{ alignSelf: "center", maxWidth: "100%" }}
        />
        <Button variant="secondary" label={t("common.done")} context={label} onPress={takeWhatItShows} />
      </>
    ),
  };
};
