import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSession } from "../session/SessionProvider";
import { colors, ui } from "../ui/styles";

type Failure = "unreachable" | "rate-limited" | "share-failed" | "signed-out";

const problems = {
  unreachable: "common.unreachable",
  "signed-out": "yourData.signInAgainToDelete",
  "rate-limited": "yourData.exportRateLimited",
  "share-failed": "yourData.shareFailed",
} as const satisfies Readonly<Record<Failure, string>>;

export const YourDataScreen = () => {
  const { t } = useTranslation();
  const { exportHousehold, deleteHousehold, signOut, signInAgain } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | undefined>();

  const run = async (call: () => Promise<Result<void, Failure>>) => {
    setBusy(true);
    setFailure(undefined);
    try {
      const result = await call();
      if (!result.ok) setFailure(result.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={ui.screen} contentContainerStyle={ui.content}>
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
        onPress={() => run(exportHousehold)}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{t("yourData.export")}</Text>
      </Pressable>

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
            onPress={() => run(deleteHousehold)}
            style={[ui.button, styles.destructive]}
          >
            <Text style={ui.buttonLabel}>{t("yourData.confirmDelete")}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              setConfirming(false);
              setFailure(undefined);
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

      {failure ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {t(problems[failure])}
        </Text>
      ) : null}
      <Text accessibilityRole="header" style={ui.heading}>
        {t("yourData.signOutTitle")}
      </Text>
      <Text style={ui.body}>{t("yourData.signOutBody")}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={() => run(signOut)}
        style={ui.button}
      >
        <Text style={ui.buttonLabel}>{t("yourData.signOut")}</Text>
      </Pressable>

      {failure === "signed-out" ? (
        <Pressable accessibilityRole="button" onPress={signInAgain} style={ui.button}>
          <Text style={ui.buttonLabel}>{t("yourData.signInAgain")}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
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
