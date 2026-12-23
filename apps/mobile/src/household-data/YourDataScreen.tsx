import type { Result } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { uploadUnderWay } from "../recording/upload-under-way";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { type FailureOffer, type ProblemsByAction, type YourDataAction, afterSignOutPressed, backWaitsFor, failureOffer } from "./core";

type ShownFailure = { readonly action: YourDataAction; readonly offer: FailureOffer };

export const YourDataScreen = () => {
  const { t } = useTranslation();
  const { exportHousehold, deleteHousehold, signOut, signInAgain } = useSession();
  const [confirming, setConfirming] = useState(false);
  const [askingToSignOut, setAskingToSignOut] = useState(false);
  const [running, setRunning] = useState<YourDataAction>();
  const busy = running !== undefined;
  const [failed, setFailed] = useState<ShownFailure | undefined>();

  const run = async <Action extends YourDataAction>(
    action: Action,
    call: () => Promise<Result<void, ProblemsByAction[Action]>>,
  ) => {
    setRunning(action);
    setFailed(undefined);
    try {
      const result = await call();
      if (!result.ok) setFailed({ action, offer: failureOffer({ action, problem: result.error }) });
    } finally {
      setRunning(undefined);
    }
  };

  const signOutNow = () => run("sign-out", signOut);

  const signOutPressed = () => {
    if (afterSignOutPressed(uploadUnderWay.isOne()) === "ask") return setAskingToSignOut(true);
    signOutNow();
  };

  const problemWith = (action: YourDataAction) =>
    failed?.action === action ? (
      <>
        <Notice tone="error" message={t(failed.offer.message)} />
        {failed.offer.next === "sign-in-again" ? <Button label={t("yourData.signInAgain")} onPress={signInAgain} /> : null}
      </>
    ) : null;

  return (
    <Screen wayBackDisabled={backWaitsFor(running)}>
      <Heading>{t("yourData.title")}</Heading>

      <Card>
        <Heading level="heading">{t("yourData.exportTitle")}</Heading>
        <Text>{t("yourData.exportBody")}</Text>
        <Button
          label={t("yourData.export")}
          disabled={busy}
          onPress={() => run("export", exportHousehold)}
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
        <DestructiveQuestion
          asks="delete-household"
          title={t("yourData.confirmTitle")}
          text={t("yourData.confirmBody")}
          problem={problemWith("delete")}
          busy={busy}
          onKeep={() => {
            setConfirming(false);
            setFailed(undefined);
          }}
          onConfirm={() => run("delete", deleteHousehold)}
        />
      )}

      <Card>
        <Heading level="heading">{t("yourData.signOutTitle")}</Heading>
        <Text>{t("yourData.signOutBody")}</Text>
        {!askingToSignOut && (
          <>
            <Button label={t("yourData.signOut")} disabled={busy} onPress={signOutPressed} />
            {problemWith("sign-out")}
          </>
        )}
      </Card>
      {askingToSignOut && (
        <DestructiveQuestion
          asks="sign-out-during-upload"
          text={t("yourData.signOutDuringUploadQuestion")}
          problem={problemWith("sign-out")}
          busy={busy}
          onKeep={() => {
            setAskingToSignOut(false);
            setFailed(undefined);
          }}
          onConfirm={signOutNow}
        />
      )}
    </Screen>
  );
};
