import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../session/SessionProvider";
import { colors, ui } from "../ui/styles";

type Failure = "unreachable" | "rate-limited" | "share-failed" | "signed-out";
type Action = "export" | "delete" | "sign-out";

const problems = {
  unreachable: "common.unreachable",
  "signed-out": "yourData.signInAgainToDelete",
  "rate-limited": "yourData.exportRateLimited",
  "share-failed": "yourData.shareFailed",
} as const satisfies Readonly<Record<Failure, string>>;

const messageFor = (action: Action, problem: Failure) =>
  action === "sign-out" && problem === "rate-limited" ? "yourData.signOutRateLimited" : problems[problem];

export const YourDataScreen = () => {
  const { t } = useTranslation();
  const { exportHousehold, deleteHousehold, signOut, signInAgain } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ readonly action: Action; readonly problem: Failure } | undefined>();

  const run = async (action: Action, call: () => Promise<Result<void, Failure>>) => {
    setBusy(true);
    setFailed(undefined);
    try {
      const result = await call();
      if (!result.ok) setFailed({ action, problem: result.error });
    } finally {
      setBusy(false);
    }
  };

  const problemWith = (action: Action) =>
    failed?.action === action ? (
      <>
        <Text accessibilityRole="alert" style={ui.error}>
          {t(messageFor(action, failed.problem))}
        </Text>
        {failed.problem === "signed-out" ? (
          <Pressable accessibilityRole="button" onPress={signInAgain} style={ui.button}>
            <Text style={ui.buttonLabel}>{t("yourData.signInAgain")}</Text>
          </Pressable>
        ) : null}
      </>
    ) : null;

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text accessibilityRole="header" style={ui.title}>
          {t("yourData.title")}
        </Text>

        <Text accessibilityRole="header" style={ui.heading}>
          {t("yourData.exportTitle")}
        </Text>
        <Text style={ui.body}>{t("yourData.exportBody")}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => run("export", exportHousehold)}
          style={ui.button}
        >
          <Text style={ui.buttonLabel}>{t("yourData.export")}</Text>
        </Pressable>
        {problemWith("export")}

        <Text accessibilityRole="header" style={ui.heading}>
          {t("yourData.deleteTitle")}
        </Text>
        <Text style={ui.body}>{t("yourData.deleteBody")}</Text>
        {confirming ? (
          <View style={styles.confirm}>
            <Text accessibilityRole="header" style={ui.label}>
              {t("yourData.confirmTitle")}
            </Text>
            <Text style={ui.body}>{t("yourData.confirmBody")}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => run("delete", deleteHousehold)}
              style={[ui.button, styles.destructive]}
            >
              <Text style={ui.buttonLabel}>{t("yourData.confirmDelete")}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => {
                setConfirming(false);
                setFailed(undefined);
              }}
              style={styles.cancel}
            >
              <Text style={ui.link}>{t("yourData.cancel")}</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setConfirming(true)}
            style={[ui.button, styles.destructive]}
          >
            <Text style={ui.buttonLabel}>{t("yourData.delete")}</Text>
          </Pressable>
        )}
        {problemWith("delete")}

        <Text accessibilityRole="header" style={ui.heading}>
          {t("yourData.signOutTitle")}
        </Text>
        <Text style={ui.body}>{t("yourData.signOutBody")}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => run("sign-out", signOut)}
          style={ui.button}
        >
          <Text style={ui.buttonLabel}>{t("yourData.signOut")}</Text>
        </Pressable>
        {problemWith("sign-out")}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  confirm: {
    gap: 12,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.destructive,
  },
  destructive: { backgroundColor: colors.destructive },
  cancel: { alignItems: "center", paddingVertical: 8 },
});
