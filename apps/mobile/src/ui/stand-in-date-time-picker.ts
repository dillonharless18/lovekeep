import type { AndroidNativeProps } from "@react-native-community/datetimepicker";

let dialog: AndroidNativeProps | undefined;

const openDialog = (): AndroidNativeProps => {
  if (!dialog) throw new Error("No picker dialog is open");
  return dialog;
};

export const dateTimePicker = {
  DateTimePickerAndroid: {
    open: (props: AndroidNativeProps) => {
      dialog = props;
    },
  },
};

export const standIn = {
  reset: () => {
    dialog = undefined;
  },
  shown: () => dialog && { mode: dialog.mode, value: dialog.value, timeZoneName: dialog.timeZoneName },
  pressOk: (picked: Date) => {
    const { onValueChange } = openDialog();
    dialog = undefined;
    onValueChange?.({ nativeEvent: { timestamp: picked.getTime(), utcOffset: 0 } }, picked);
  },
  pressCancel: () => {
    const { onDismiss } = openDialog();
    dialog = undefined;
    onDismiss?.();
  },
};
