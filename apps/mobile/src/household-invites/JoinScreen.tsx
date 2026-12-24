import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { joinNoticeIsAProblem, type JoinNotice, type JoinShown } from "./joining";
import type { Joining } from "./useJoining";

const JoinNoticeShown = ({ notice }: { readonly notice: JoinNotice | undefined }) => {
  const { t } = useTranslation();
  return notice ? <Notice tone={joinNoticeIsAProblem(notice) ? "error" : "info"} message={t(notice)} /> : null;
};

const EnterCode = (props: {
  readonly notice: JoinNotice | undefined;
  readonly joining: Joining;
  readonly onSetUpInstead: (() => void) | undefined;
}) => {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const { notice, joining } = props;
  return (
    <Screen>
      <Heading>{t("join.title")}</Heading>
      <Text>{t("join.intro")}</Text>
      <Card>
        <TextField
          label={t("join.code")}
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
        />
        <Text variant="small" tone="muted">
          {t("join.codeHint")}
        </Text>
      </Card>
      <JoinNoticeShown notice={notice} />
      <Button label={t("join.send")} disabled={joining.busy} onPress={() => joining.send(typed)} />
      {props.onSetUpInstead && (
        <Button
          variant="secondary"
          label={t("join.setUpInstead")}
          disabled={joining.busy}
          onPress={props.onSetUpInstead}
        />
      )}
    </Screen>
  );
};

type WaitingShown = Extract<JoinShown, { kind: "waiting" }>;

const Waiting = (props: { readonly shown: WaitingShown; readonly joining: Joining }) => {
  const { t } = useTranslation();
  const { shown, joining } = props;
  return (
    <Screen>
      <Heading>{t(shown.onAnotherCode ? "join.waitingOnAnotherTitle" : "join.waitingTitle")}</Heading>
      <Card>
        <Text>{t(shown.onAnotherCode ? "join.alreadyWaiting" : "join.waitingBody")}</Text>
        <Text tone="muted">{t("join.waitingLater")}</Text>
      </Card>
      <JoinNoticeShown notice={shown.notice} />
      <Button variant="secondary" label={t("join.withdraw")} disabled={joining.busy} onPress={joining.withdraw} />
    </Screen>
  );
};

const AlreadyHasOne = (props: {
  readonly message: "join.ownHousehold" | "join.alreadyIn";
  readonly joining: Joining;
  readonly onOpenYourData?: (() => void) | undefined;
}) => {
  const { t } = useTranslation();
  return (
    <Screen>
      <Heading>{t("join.title")}</Heading>
      <Notice message={t(props.message)} />
      <Button label={t("invite.goHome")} disabled={props.joining.busy} onPress={props.joining.goHome} />
      {props.onOpenYourData && (
        <Button
          variant="secondary"
          label={t("home.yourData")}
          disabled={props.joining.busy}
          onPress={props.onOpenYourData}
        />
      )}
    </Screen>
  );
};

export type JoinScreenShown = Exclude<JoinShown, { kind: "checking" | "set-up" }>;

export const JoinScreen = (props: {
  readonly shown: JoinScreenShown;
  readonly joining: Joining;
  readonly onSetUpInstead?: () => void;
  readonly onOpenYourData?: () => void;
}) => {
  const { shown, joining } = props;
  switch (shown.kind) {
    case "unreachable":
      return (
        <Screen>
          <UnreachableNotice onRetry={joining.tryAgain} />
        </Screen>
      );
    case "enter-code":
      return <EnterCode notice={shown.notice} joining={joining} onSetUpInstead={props.onSetUpInstead} />;
    case "waiting":
      return <Waiting shown={shown} joining={joining} />;
    case "own-household":
      return (
        <AlreadyHasOne message="join.ownHousehold" joining={joining} onOpenYourData={props.onOpenYourData} />
      );
    case "already-in":
      return <AlreadyHasOne message="join.alreadyIn" joining={joining} />;
  }
};
