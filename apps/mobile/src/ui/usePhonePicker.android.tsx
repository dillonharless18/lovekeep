import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import type { PhonePicker, PhonePickerRequest } from "./phone-picker";

export const usePhonePicker = ({ mode, value, timeZone, onPick }: PhonePickerRequest): PhonePicker => ({
  toggle: () =>
    DateTimePickerAndroid.open({
      mode,
      value,
      timeZoneName: timeZone,
      onValueChange: (_, picked) => onPick(picked),
    }),
});
