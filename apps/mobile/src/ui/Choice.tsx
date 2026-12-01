import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "./styles";
import { themes } from "./tokens";

const ink = themes.light.colours.ink;

export const Choice = (props: {
  readonly label: string;
  readonly selected: boolean;
  readonly onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="radio"
    accessibilityState={{ selected: props.selected }}
    accessibilityLabel={props.label}
    onPress={props.onPress}
    style={[styles.choice, props.selected && styles.chosen]}
  >
    <Text style={[styles.choiceLabel, props.selected && styles.chosenLabel]}>{props.label}</Text>
  </Pressable>
);

export const Choices = ({ children }: { readonly children: ReactNode }) => (
  <View style={styles.choices}>{children}</View>
);

const styles = StyleSheet.create({
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chosen: { backgroundColor: ink, borderColor: ink },
  choiceLabel: { fontSize: 15 },
  chosenLabel: { color: "#fff" },
});
