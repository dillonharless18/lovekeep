import type { MeetingId } from "@kin/shared";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDeps } from "../deps";
import { youAndPartner } from "../household/core";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicInbox } from "../topics/TopicInbox";
import { ui } from "../ui/styles";
import { afterMeetingStarted, type MeetingStartShown } from "./core";

const openConsent = (meetingId: MeetingId) =>
  router.push({ pathname: "/consent", params: { meeting: meetingId } });

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { offlineStore } = useDeps();
  const { call, viewSavedHousehold } = useSession();
  const { you, partner } = youAndPartner(useHousehold());
  const [starting, setStarting] = useState(false);
  const [start, setStart] = useState<MeetingStartShown | undefined>();
  const [noSavedCopy, setNoSavedCopy] = useState(false);

  const openSavedCopy = async () => {
    if (!(await viewSavedHousehold())) setNoSavedCopy(true);
  };

  const startMeeting = async () => {
    setStarting(true);
    try {
      const shown = afterMeetingStarted(await call((api, token) => api.startMeeting(token)));
      setStart(shown);
      if (shown?.kind === "needs-consent") openConsent(shown.meetingId);
    } finally {
      setStarting(false);
    }
  };

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>
          {t("home.welcome", { you: you.name, partner: partner.name })}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={starting}
          onPress={startMeeting}
          style={ui.button}
        >
          <Text style={ui.buttonLabel}>{t("home.startMeeting")}</Text>
        </Pressable>
        {start?.kind === "started" && <Text style={ui.body}>{t("home.meetingStarted")}</Text>}
        {start?.kind === "needs-consent" && (
          <>
            <Text style={ui.body}>{t("home.consentNeeded")}</Text>
            <Pressable accessibilityRole="button" onPress={() => openConsent(start.meetingId)}>
              <Text style={ui.link}>{t("home.giveConsent")}</Text>
            </Pressable>
          </>
        )}
        {start?.kind === "unreachable" && (
          <Text accessibilityRole="alert" style={ui.error}>
            {t("common.unreachable")}
          </Text>
        )}
        <TopicInbox you={you.id} />
        <View style={styles.links}>
          <Pressable accessibilityRole="button" onPress={() => router.push("/agenda")}>
            <Text style={ui.link}>{t("home.agenda")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/schedule")}>
            <Text style={ui.link}>{t("home.schedule")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/important-dates")}>
            <Text style={ui.link}>{t("home.importantDates")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/household")}>
            <Text style={ui.link}>{t("home.editHousehold")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => router.push("/your-data")}>
            <Text style={ui.link}>{t("home.yourData")}</Text>
          </Pressable>
          {offlineStore && (
            <Pressable accessibilityRole="button" onPress={openSavedCopy}>
              <Text style={ui.link}>{t("offline.title")}</Text>
            </Pressable>
          )}
          {noSavedCopy && <Text accessibilityRole="alert" style={ui.hint}>{t("offline.noCopy")}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  title: { fontSize: 24, textAlign: "center" },
  links: { alignItems: "center", gap: 16, marginTop: 16 },
});
