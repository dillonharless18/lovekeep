import { formatDateTime, formatDayOfYear, todayFor } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDeps } from "../deps";
import { inCalendarOrder } from "../important-dates/core";
import { ui } from "../ui/styles";
import type { OfflineHousehold } from "./core";

export const OfflineHouseholdScreen = ({ saved, retry }: {
  saved: OfflineHousehold;
  retry: () => Promise<void>;
}) => {
  const { t } = useTranslation();
  const { clock } = useDeps();
  const [checking, setChecking] = useState(false);
  const now = clock.now();
  const { language, timeZone } = saved;
  const lastSaved = formatDateTime(new Date(saved.savedAt), { language, timeZone });
  const { schedule } = saved;
  const meetings = schedule?.upcoming.filter(
    (meeting) => meeting.status !== "skipped" && Date.parse(meeting.startsAt) >= now.getTime(),
  );
  const dates = saved.importantDates && inCalendarOrder(saved.importantDates.importantDates, todayFor(saved, now));
  const topics = saved.topics?.topics;

  const reconnect = async () => {
    setChecking(true);
    try {
      await retry();
    } finally {
      setChecking(false);
    }
  };

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text accessibilityRole="header" style={ui.title}>{t("offline.title")}</Text>
        <Text style={ui.body}>{t("offline.lastSaved", { when: lastSaved })}</Text>
        <Text style={ui.hint}>{t("offline.readOnly")}</Text>
        <Pressable accessibilityRole="button" disabled={checking} onPress={reconnect} style={ui.button}>
          <Text style={ui.buttonLabel}>{t(checking ? "offline.checking" : "offline.reconnect")}</Text>
        </Pressable>

        <View>
          <Text accessibilityRole="header" style={ui.heading}>{t("home.schedule")}</Text>
          {meetings?.length ? meetings.map((meeting) => (
            <Text key={meeting.occurrence} style={ui.body}>
              {formatDateTime(new Date(meeting.startsAt), { language, timeZone: schedule?.timeZone ?? timeZone })}
            </Text>
          )) : (
            <Text style={ui.hint}>{t(saved.schedule === undefined ? "offline.unsaved" : "offline.noMeetings")}</Text>
          )}
        </View>

        <View>
          <Text accessibilityRole="header" style={ui.heading}>{t("home.importantDates")}</Text>
          {dates?.length ? dates.map(({ importantDate }) => (
            <Text key={importantDate.id} style={ui.body}>
              {t("offline.date", {
                title: importantDate.title,
                when: formatDayOfYear(importantDate.kind === "custom"
                  ? importantDate
                  : { month: importantDate.month, day: importantDate.day }, language),
              })}
            </Text>
          )) : <Text style={ui.hint}>{t(dates ? "offline.noDates" : "offline.unsaved")}</Text>}
        </View>

        <View>
          <Text accessibilityRole="header" style={ui.heading}>{t("offline.topics")}</Text>
          {topics?.length ? topics.map((topic) => (
            <Text key={topic.id} style={ui.body}>{topic.text}</Text>
          )) : <Text style={ui.hint}>{t(topics ? "offline.noTopics" : "offline.unsaved")}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};
