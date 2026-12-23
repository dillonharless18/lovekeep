import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { type FailureOffer, type YourDataAction, type YourDataFailure, failureOffer } from "./core";

type ShownFailure = { readonly action: YourDataAction; readonly offer: FailureOffer };

export const YourDataScreen = () => {
  const { t } = useTranslation();
  const { exportHousehold, deleteHousehold, signOut, signInAgain } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<YourDataAction>();
  const busy = running !== undefined;
  const [failed, setFailed] = useState<ShownFailure | undefined>();

  const run = async <Problem extends string>(
    action: YourDataAction,
    call: () => Promise<Result<void, Problem>>,
    failureOf: (problem: Problem) => YourDataFailure,
  ) => {
    setRunning(action);
    setFailed(undefined);
    try {
      const result = await call();
      if (!result.ok) {
        const failure = failureOf(result.error);
        setFailed({ action: failure.action, offer: failureOffer(failure) });
      }
    } finally {
      setRunning(undefined);
    }
  };

  const problemWith = (action: YourDataAction) =>
    failed?.action === action ? (
      <>
        <Notice tone="error" message={t(failed.offer.message)} />
        {failed.offer.next === "sign-in-again" ? <Button label={t("yourData.signInAgain")} onPress={signInAgain} /> : null}
      </>
    ) : null;

  return (
    <Screen wayBackDisabled={running === "delete"}>
      <Heading>{t("yourData.title")}</Heading>

      <Card>
        <Heading level="heading">{t("yourData.exportTitle")}</Heading>
        <Text>{t("yourData.exportBody")}</Text>
        <Button
          label={t("yourData.export")}
          disabled={busy}
          onPress={() => run("export", exportHousehold, (problem) => ({ action: "export", problem }))}
        />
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
            onPress={() => run("delete", deleteHousehold, (problem) => ({ action: "delete", problem }))}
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
        <Button
          label={t("yourData.signOut")}
          disabled={busy}
          onPress={() => run("sign-out", signOut, (problem) => ({ action: "sign-out", problem }))}
        />
        {problemWith("sign-out")}
      </Card>
    </Screen>
  );
};
