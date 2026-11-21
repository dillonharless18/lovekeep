import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { youAndPartner } from "../household/core";
import { useHousehold } from "../session/SessionProvider";
import { TopicInbox } from "../topics/TopicInbox";
import { ui } from "../ui/styles";

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { you, partner } = youAndPartner(useHousehold());

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>
          {t("home.welcome", { you: you.name, partner: partner.name })}
        </Text>
        <TopicInbox you={you.id} />
        <View style={styles.links}>
          <Pressable accessibilityRole="button" onPress={() => router.push("/household")}>
            <Text style={ui.link}>{t("home.editHousehold")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/your-data")}>
            <Text style={ui.link}>{t("home.yourData")}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 24, textAlign: "center" },
  links: { alignItems: "center", gap: 16, marginTop: 16 },
});
