import { StyleSheet } from "react-native";
import { themes } from "./tokens";

const light = themes.light.colours;

export const colors = {
  ink: light.ink,
  border: light.outline,
  destructive: light.danger,
} as const;

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: light.ground },
  content: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: "700", color: light.ink },
  heading: { fontSize: 20, fontWeight: "600", marginTop: 8, color: light.ink },
  body: { fontSize: 17, lineHeight: 24, color: light.ink },
  hint: { fontSize: 15, lineHeight: 20, color: light.muted },
  error: { fontSize: 15, color: colors.destructive },
  label: { fontSize: 15, fontWeight: "600", color: light.ink },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 17,
    color: light.ink,
    backgroundColor: light.surface,
  },
  button: {
    borderRadius: 8,
    backgroundColor: light.primary,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonLabel: { color: light.onPrimary, fontSize: 17, fontWeight: "600" },
  link: { fontSize: 17, color: light.ink, textDecorationLine: "underline" },
  listRow: { gap: 4, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: light.divider },
});
