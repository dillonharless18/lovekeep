import type { Result } from "@lovekeep/shared";
import { useNavigation } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { leftBehindNow, nothingLeftBehind } from "../recording/left-behind";
import { recorderNow } from "../recording/recorder-now";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { accountEndingIn, type FailureOffer, type ProblemsByAction, type AtStake, type SessionEnding, type YourDataAction, atStakeFrom, backWaitsFor, failureOffer, questionBefore, recordingStartedSince } from "./core";

type ShownFailure = { readonly action: YourDataAction; readonly offer: FailureOffer };

export const YourDataScreen = () => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { state, recheck, exportHousehold, leaveHousehold, deleteHousehold, signOut, signInAgain } = useSession();
  const account = accountEndingIn(state.status === "ready" ? state.household : undefined);
  const [askingAbout, setAskingAbout] = useState<"account" | "sign-out" | "sign-in-again">();
  const asking = askingAbout === "account" ? account.kind : askingAbout;
  const { kept } = useRecordingNotes();
  const [atStake, setAtStake] = useState<AtStake>();
  const [running, setRunning] = useState<YourDataAction>();
  const [lookingWhoIsHere, setLookingWhoIsHere] = useState(false);
  const busy = running !== undefined || lookingWhoIsHere;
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

  useEffect(() => {
    if (!asking) return;
    let answered = false;
    void nothingLeftBehind((leftBehind) => {
      if (answered) return;
      const now = atStakeFrom(leftBehind, kept() !== undefined);
      setAtStake(now);
      if (!questionBefore(asking, now)) setAskingAbout(undefined);
    });
    return () => {
      answered = true;
    };
  }, [asking, kept]);

  const atStakeNow = () => atStakeFrom(leftBehindNow(), kept() !== undefined);

  const ask = (about: typeof askingAbout) => {
    setAskingAbout(about);
    setAtStake(atStakeNow());
    setFailed(undefined);
  };

  const askAboutTheAccount = async () => {
    setLookingWhoIsHere(true);
    setFailed(undefined);
    const checked = await recheck();
    setLookingWhoIsHere(false);
    if (checked.ok) ask("account");
    else setFailed({ action: account.kind, offer: failureOffer({ action: account.kind, problem: checked.error }) });
  };

  const signOutNow = () => {
    const startsWhenPressed = recorderNow.startsSoFar();
    return signOut({
      recordingStartedSince: () =>
        recordingStartedSince({
          startedSincePressed: recorderNow.startsSoFar() !== startsWhenPressed,
          recorderHoldsSomething: recorderNow.holdsSomething(),
          recordingKept: kept() !== undefined,
          leftBehind: leftBehindNow(),
        }),
      screen: () => (navigation.isFocused() ? "on-your-data" : "left"),
    });
  };

  const endings = {
    leave: () => run("leave", leaveHousehold),
    delete: () => run("delete", deleteHousehold),
    "sign-out": () => run("sign-out", signOutNow),
    "sign-in-again": signInAgain,
  } as const satisfies Record<SessionEnding, () => Promise<void>>;

  const askOrGoAhead = (ending: "sign-out" | "sign-in-again") =>
    questionBefore(ending, atStakeNow()) ? ask(ending) : endings[ending]();

  const question = asking && questionBefore(asking, atStake);

  const problemWith = (...actions: readonly YourDataAction[]) =>
    failed && actions.includes(failed.action) ? (
      <>
        <Notice tone="error" message={t(failed.offer.message)} />
        {failed.offer.next === "sign-in-again" ? <Button label={t("yourData.signInAgain")} onPress={() => askOrGoAhead("sign-in-again")} /> : null}
      </>
    ) : null;

  const questionOf = (ending: SessionEnding, problem?: ReactNode) =>
    asking === ending &&
    question && (
      <DestructiveQuestion
        key={question.text}
        asks={question.asks}
        title={t(question.title)}
        text={t(question.text, account.kind === "leave" ? { partner: account.partner } : {})}
        more={question.more && t(question.more)}
        problem={problem}
        busy={busy}
        onKeep={() => ask(undefined)}
        onConfirm={endings[ending]}
      />
    );
  const accountProblem = problemWith("leave", "delete");
  const accountQuestion = questionOf(account.kind, accountProblem);
  const signOutQuestion = questionOf("sign-out", problemWith("sign-out"));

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
        <Heading level="heading">{t(account.kind === "leave" ? "yourData.leaveTitle" : "yourData.deleteTitle")}</Heading>
        <Text>{account.kind === "leave" ? t("yourData.leaveCardBody", { partner: account.partner }) : t("yourData.deleteBody")}</Text>
        {!accountQuestion && (
          <>
            <Button
              variant="destructive"
              label={t(account.kind === "leave" ? "yourData.leave" : "yourData.delete")}
              disabled={busy}
              onPress={askAboutTheAccount}
            />
            {accountProblem}
          </>
        )}
      </Card>
      {accountQuestion}
      {questionOf("sign-in-again")}

      <Card>
        <Heading level="heading">{t("yourData.signOutTitle")}</Heading>
        <Text>{t("yourData.signOutBody")}</Text>
        {!signOutQuestion && (
          <>
            <Button label={t("yourData.signOut")} disabled={busy} onPress={() => askOrGoAhead("sign-out")} />
            {problemWith("sign-out")}
          </>
        )}
      </Card>
      {signOutQuestion}
    </Screen>
  );
};
