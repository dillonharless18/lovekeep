import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { youAndPartner } from "../household/core";
import { useHousehold } from "../session/SessionProvider";
import { ui } from "../ui/styles";

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { you, partner } = youAndPartner(useHousehold());

  return (
    <View style={[ui.screen, styles.container]}>
      <Text style={styles.title}>
        {t("home.welcome", { you: you.name, partner: partner.name })}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => router.push("/household")}>
        <Text style={ui.link}>{t("home.editHousehold")}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={() => router.push("/your-data")}>
        <Text style={ui.link}>{t("home.yourData")}</Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  title: { fontSize: 24, textAlign: "center" },
});
