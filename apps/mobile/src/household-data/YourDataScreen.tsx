import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSession } from "../session/SessionProvider";
import { colors, ui } from "../ui/styles";

type Failure = "unreachable" | "rate-limited" | "share-failed";

const problems = {
  unreachable: "common.unreachable",
  "rate-limited": "yourData.exportRateLimited",
  "share-failed": "yourData.shareFailed",
} as const satisfies Readonly<Record<Failure, string>>;

type Problem = (typeof problems)[Failure];

const problemFor = (error: Failure): Problem => problems[error];

// Export the Household's data, or delete it all. Deleting asks first, on this
// screen, and once it's done the phone is signed out and back at onboarding.
export const YourDataScreen = () => {
  const { t } = useTranslation();
  const { exportHousehold, deleteHousehold } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | undefined>();

  const run = async (call: () => Promise<Result<void, Failure>>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await call();
      if (!result.ok) setProblem(problemFor(result.error));
    } finally {
      // Even if the call throws, the buttons work again.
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
              setProblem(undefined);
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

      {problem ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {t(problem)}
        </Text>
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
