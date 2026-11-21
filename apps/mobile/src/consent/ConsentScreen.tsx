import { MeetingId, type MemberId } from "@kin/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Checkbox } from "../ui/Checkbox";
import { ui } from "../ui/styles";
import { afterConsent, confirmationToggled, everyoneConfirmed, type ConsentOutcome } from "./core";

export const ConsentScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { members } = useHousehold();
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  const [confirmed, setConfirmed] = useState<ReadonlySet<MemberId>>(new Set());
  const [recording, setRecording] = useState(false);
  const [outcome, setOutcome] = useState<ConsentOutcome | undefined>();

  if (!meetingId.success || outcome?.kind === "meeting-not-found") {
    return (
      <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
        <Text style={ui.body}>{t("consent.meetingNotFound")}</Text>
      </ScrollView>
    );
  }

  if (outcome?.kind === "recorded") {
    return (
      <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
        <Text style={ui.body}>{t("consent.recorded", { name: outcome.recordingMember })}</Text>
      </ScrollView>
    );
  }

  const ready = everyoneConfirmed(members, confirmed) && !recording;
  const recordConsent = async () => {
    setRecording(true);
    try {
      setOutcome(afterConsent(await call((api, token) => api.recordConsent(token, meetingId.data))));
    } finally {
      setRecording(false);
    }
  };

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
      <Text accessibilityRole="header" style={ui.title}>
        {t("consent.title")}
      </Text>
      <Text style={ui.body}>{t("consent.intro")}</Text>
      {members.map((member) => (
        <Checkbox
          key={member.id}
          label={t("consent.memberAgrees", { name: member.name })}
          checked={confirmed.has(member.id)}
          onPress={() => setConfirmed((current) => confirmationToggled(current, member.id))}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        disabled={!ready}
        onPress={recordConsent}
        style={[ui.button, !ready && styles.waiting]}
      >
        <Text style={ui.buttonLabel}>{t("consent.confirm")}</Text>
      </Pressable>
      {outcome?.kind === "unreachable" && (
        <Text accessibilityRole="alert" style={ui.error}>
          {t("common.unreachable")}
        </Text>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  waiting: { opacity: 0.4 },
});
