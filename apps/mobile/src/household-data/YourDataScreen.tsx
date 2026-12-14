import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";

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
        <Notice tone="error" message={t(messageFor(action, failed.problem))} />
        {failed.problem === "signed-out" ? <Button label={t("yourData.signInAgain")} onPress={signInAgain} /> : null}
      </>
    ) : null;

  return (
    <Screen>
      <Heading>{t("yourData.title")}</Heading>

      <Card>
        <Heading level="heading">{t("yourData.exportTitle")}</Heading>
        <Text>{t("yourData.exportBody")}</Text>
        <Button label={t("yourData.export")} disabled={busy} onPress={() => run("export", exportHousehold)} />
        {problemWith("export")}
      </Card>

      <Card>
        <Heading level="heading">{t("yourData.deleteTitle")}</Heading>
        <Text>{t("yourData.deleteBody")}</Text>
        {!confirming && (
          <Button
            variant="destructive"
            label={t("yourData.delete")}
            disabled={busy}
            onPress={() => setConfirming(true)}
          />
        )}
      </Card>
      {confirming && (
        <Card tone="dangerTint">
          <Heading level="heading">{t("yourData.confirmTitle")}</Heading>
          <Text>{t("yourData.confirmBody")}</Text>
          <Button
            variant="destructive"
            label={t("yourData.confirmDelete")}
            disabled={busy}
            onPress={() => run("delete", deleteHousehold)}
          />
          <Button
            variant="secondary"
            label={t("yourData.cancel")}
            disabled={busy}
            onPress={() => {
              setConfirming(false);
              setFailed(undefined);
            }}
          />
          {problemWith("delete")}
        </Card>
      )}

      <Card>
        <Heading level="heading">{t("yourData.signOutTitle")}</Heading>
        <Text>{t("yourData.signOutBody")}</Text>
        <Button label={t("yourData.signOut")} disabled={busy} onPress={() => run("sign-out", signOut)} />
        {problemWith("sign-out")}
      </Card>
    </Screen>
  );
};
