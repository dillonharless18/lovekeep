import { MeetingId, type MemberId } from "@kin/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Checkbox } from "../ui/Checkbox";
import { ui } from "../ui/styles";
import { afterConsent, confirmationToggled, consentStage, everyoneConfirmed, type ConsentOutcome } from "./core";

const Layout = ({ children }: { readonly children: ReactNode }) => (
  <SafeAreaView style={ui.screen}>
    <ScrollView contentContainerStyle={ui.content}>{children}</ScrollView>
  </SafeAreaView>
);

const EndState = ({ message }: { readonly message: string }) => {
  const { t } = useTranslation();
  return (
    <Layout>
      <Text style={ui.body}>{message}</Text>
      <Pressable accessibilityRole="button" onPress={() => router.dismissTo("/")} style={ui.button}>
        <Text style={ui.buttonLabel}>{t("consent.backHome")}</Text>
      </Pressable>
    </Layout>
  );
};

export const ConsentScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { members } = useHousehold();
  const linkedMeetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting).data;
  const [confirmed, setConfirmed] = useState<ReadonlySet<MemberId>>(new Set());
  const [recording, setRecording] = useState(false);
  const recordingNow = useRef(false);
  const [outcome, setOutcome] = useState<ConsentOutcome | undefined>();

  const stage = consentStage(linkedMeetingId, outcome);
  if (stage.kind === "ended") return <EndState message={t(stage.message)} />;
  if (stage.kind === "recorded") {
    return <Redirect href={{ pathname: "/record", params: { meeting: stage.meetingId } }} />;
  }

  const { meetingId } = stage;
  const ready = everyoneConfirmed(members, confirmed) && !recording;
  const recordConsent = async () => {
    if (recordingNow.current) return;
    recordingNow.current = true;
    setRecording(true);
    try {
      setOutcome(afterConsent(await call((api, token) => api.recordConsent(token, meetingId))));
    } finally {
      recordingNow.current = false;
      setRecording(false);
    }
  };

  return (
    <Layout>
      <Text accessibilityRole="header" style={ui.title}>
        {t("consent.title")}
      </Text>
      <Text style={ui.body}>{t("consent.intro")}</Text>
      {members.map((member) => (
        <Checkbox
          key={member.id}
          label={t("consent.memberAgrees", { name: member.name })}
          checked={confirmed.has(member.id)}
          disabled={recording}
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
      {stage.unreachable && (
        <Text accessibilityRole="alert" style={ui.error}>
          {t("common.unreachable")}
        </Text>
      )}
    </Layout>
  );
};

const styles = StyleSheet.create({
  waiting: { opacity: 0.4 },
});
