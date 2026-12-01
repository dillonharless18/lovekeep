import { StyleSheet } from "react-native";

export const colors = {
  ink: "#222",
  border: "#ccc",
  destructive: "#b00020",
} as const;

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: "700" },
  heading: { fontSize: 20, fontWeight: "600", marginTop: 8 },
  body: { fontSize: 17, lineHeight: 24 },
  hint: { fontSize: 15, lineHeight: 20, color: "#666" },
  error: { fontSize: 15, color: colors.destructive },
  label: { fontSize: 15, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 17,
  },
  button: {
    borderRadius: 8,
    backgroundColor: colors.ink,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonLabel: { color: "#fff", fontSize: 17, fontWeight: "600" },
  link: { fontSize: 17, color: "#2a5bd7" },
  listRow: { gap: 4, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});
