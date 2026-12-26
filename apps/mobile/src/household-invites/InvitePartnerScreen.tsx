import { formatWeekdayDayAndTime } from "@lovekeep/shared";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { youAndPartner } from "../household/core";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { offersJoining, spokenJoinCode, type InviteShown } from "./inviting";
import { Note } from "./Note";
import { useHouseholdInvite, type HouseholdInvite } from "./useHouseholdInvite";
import { WasThatYourPartner } from "./WasThatYourPartner";

const CodeToShare = (props: { readonly joinCode: string; readonly when: string; readonly invite: HouseholdInvite }) => {
  const { t } = useTranslation();
  const { joinCode, when, invite } = props;
  return (
    <Card>
      <Heading level="heading">{t("invite.codeTitle")}</Heading>
      <Text variant="title" accessibilityLabel={spokenJoinCode(joinCode)}>
        {joinCode}
      </Text>
      <Text>{t("invite.worksUntil", { when })}</Text>
      <Text tone="muted">{t("invite.shownOnce")}</Text>
      <Button
        label={t("invite.share")}
        disabled={invite.busy}
        onPress={() => invite.share(t("invite.shareMessage", { code: joinCode, when }))}
      />
    </Card>
  );
};

const QUESTION_TEXT = {
  "replace-join-code": "invite.newCodeQuestion",
  "cancel-join-code": "invite.cancelQuestion",
} as const;

const CodeOut = (props: { readonly shown: Extract<InviteShown, { kind: "code-out" }>; readonly invite: HouseholdInvite }) => {
  const { t } = useTranslation();
  const { language, timeZone } = useHousehold();
  const [asking, setAsking] = useState<keyof typeof QUESTION_TEXT>();
  const { shown, invite } = props;
  const when = formatWeekdayDayAndTime(new Date(shown.expiresAt), timeZone, language);
  const answered = (action: () => Promise<void>) => action().then(() => setAsking(undefined));

  return (
    <>
      {shown.joinCode === undefined ? (
        <Card>
          <Text>{t("invite.codeOut", { when })}</Text>
        </Card>
      ) : (
        <CodeToShare joinCode={shown.joinCode} when={when} invite={invite} />
      )}
      <Note note={invite.held.note} />
      {asking && (
        <DestructiveQuestion
          asks={asking}
          text={t(QUESTION_TEXT[asking])}
          busy={invite.busy}
          onKeep={() => setAsking(undefined)}
          onConfirm={() => answered(asking === "cancel-join-code" ? invite.cancel : invite.make)}
        />
      )}
      {asking === undefined && (
        <>
          <Button variant="secondary" label={t("invite.newCode")} disabled={invite.busy} onPress={() => setAsking("replace-join-code")} />
          <Button variant="destructive" label={t("invite.cancelCode")} disabled={invite.busy} onPress={() => setAsking("cancel-join-code")} />
        </>
      )}
    </>
  );
};

const Shown = ({ invite }: { readonly invite: HouseholdInvite }) => {
  const { t } = useTranslation();
  const { shown, note } = invite.held;
  switch (shown.kind) {
    case "loading":
      return null;
    case "unreachable":
      return <UnreachableNotice onRetry={invite.tryAgain} />;
    case "no-code":
      return (
        <>
          <Note note={note} />
          <Button label={t("invite.getCode")} disabled={invite.busy} onPress={invite.make} />
        </>
      );
    case "code-out":
      return <CodeOut shown={shown} invite={invite} />;
    case "someone-waiting":
      return <WasThatYourPartner key={shown.waitingJoin.id} waitingJoin={shown.waitingJoin} invite={invite} />;
  }
};

const HaveACode = () => {
  const { t } = useTranslation();
  return (
    <Card tone="fill">
      <Text>{t("join.offerInstead")}</Text>
      <Button variant="secondary" label={t("join.haveACode")} onPress={() => router.push("/join-code")} />
    </Card>
  );
};

const Inviting = ({ partnerName }: { readonly partnerName: string }) => {
  const { t } = useTranslation();
  const invite = useHouseholdInvite();
  return (
    <>
      <Text>{t("invite.intro", { partner: partnerName })}</Text>
      <Shown invite={invite} />
      {offersJoining(invite.held) && <HaveACode />}
    </>
  );
};

const Joined = ({ partnerName }: { readonly partnerName: string }) => {
  const { t } = useTranslation();
  return (
    <>
      <Notice tone="highlight" message={t("invite.joined", { partner: partnerName })} />
      <Button label={t("invite.goHome")} onPress={() => router.dismissTo("/")} />
    </>
  );
};

export const InvitePartnerScreen = () => {
  const { t } = useTranslation();
  const { recheck } = useSession();
  useRefreshOnReturn(recheck, "loads");
  const { partner } = youAndPartner(useHousehold());
  return (
    <Screen>
      <Heading>{t("invite.title")}</Heading>
      {partner.linked ? <Joined partnerName={partner.name} /> : <Inviting partnerName={partner.name} />}
    </Screen>
  );
};
