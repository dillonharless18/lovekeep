import { Pressable, StyleSheet, Text, View } from "react-native";
import { ui } from "./styles";
import { themes } from "./tokens";

const ink = themes.light.colours.ink;

export const Checkbox = (props: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="checkbox"
    accessibilityState={{ checked: props.checked, disabled: props.disabled }}
    accessibilityLabel={props.label}
    disabled={props.disabled}
    onPress={props.onPress}
    hitSlop={8}
    style={styles.row}
  >
    <View style={[styles.box, props.checked && styles.checked]}>
      {props.checked && <Text style={styles.tick}>✓</Text>}
    </View>
    <Text style={[ui.body, styles.label]}>{props.label}</Text>
  </Pressable>
);

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderColor: ink,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: ink },
  tick: { color: "#fff", fontSize: 16, fontWeight: "700" },
  label: { flex: 1 },
});
