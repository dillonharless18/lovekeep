import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { youAndPartner } from "../household/core";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicInbox } from "../topics/TopicInbox";
import { ui } from "../ui/styles";

type StartState = "idle" | "starting" | "started" | "unreachable";

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { you, partner } = youAndPartner(useHousehold());
  const [start, setStart] = useState<StartState>("idle");

  // Starts a Meeting now, with or without a schedule. Recording it arrives
  // with ticket 09.
  const startMeeting = async () => {
    setStart("starting");
    const started = await call((api, token) => api.startMeeting(token));
    setStart(started.ok ? "started" : "unreachable");
  };

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>
          {t("home.welcome", { you: you.name, partner: partner.name })}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={start === "starting"}
          onPress={startMeeting}
          style={ui.button}
        >
          <Text style={ui.buttonLabel}>{t("home.startMeeting")}</Text>
        </Pressable>
        {start === "started" && <Text style={ui.body}>{t("home.meetingStarted")}</Text>}
        {start === "unreachable" && (
          <Text accessibilityRole="alert" style={ui.error}>
            {t("common.unreachable")}
          </Text>
        )}
        <TopicInbox you={you.id} />
        <View style={styles.links}>
          <Pressable accessibilityRole="button" onPress={() => router.push("/schedule")}>
            <Text style={ui.link}>{t("home.schedule")}</Text>
          </Pressable>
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
