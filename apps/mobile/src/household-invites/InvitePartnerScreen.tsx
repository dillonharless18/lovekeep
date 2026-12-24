import { formatWeekdayDayAndTime } from "@kin/shared";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { youAndPartner } from "../household/core";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { noteIsAProblem, spokenJoinCode, type InviteNote, type InviteShown } from "./core";
import { useHouseholdInvite } from "./useHouseholdInvite";

type Invite = ReturnType<typeof useHouseholdInvite>;

const Note = ({ note }: { readonly note: InviteNote | undefined }) => {
  const { t } = useTranslation();
  return note ? <Notice tone={noteIsAProblem(note) ? "error" : "info"} message={t(note)} /> : null;
};

const CodeToShare = (props: { readonly joinCode: string; readonly when: string; readonly invite: Invite }) => {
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

const CodeOut = (props: { readonly shown: Extract<InviteShown, { kind: "code-out" }>; readonly invite: Invite }) => {
  const { t } = useTranslation();
  const { language, timeZone } = useHousehold();
  const [asking, setAsking] = useState<"new-code" | "cancel">();
  const { shown, invite } = props;
  const when = formatWeekdayDayAndTime(new Date(shown.expiresAt), timeZone, language);
  const stopAsking = () => setAsking(undefined);
  const answered = async (action: () => Promise<void>) => {
    await action();
    stopAsking();
  };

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
      {asking === "new-code" && (
        <DestructiveQuestion
          asks="replace-join-code"
          text={t("invite.newCodeQuestion")}
          busy={invite.busy}
          onKeep={stopAsking}
          onConfirm={() => answered(invite.make)}
        />
      )}
      {asking === "cancel" && (
        <DestructiveQuestion
          asks="cancel-join-code"
          text={t("invite.cancelQuestion")}
          busy={invite.busy}
          onKeep={stopAsking}
          onConfirm={() => answered(invite.cancel)}
        />
      )}
      {asking === undefined && (
        <>
          <Button variant="secondary" label={t("invite.newCode")} disabled={invite.busy} onPress={() => setAsking("new-code")} />
          <Button variant="destructive" label={t("invite.cancelCode")} disabled={invite.busy} onPress={() => setAsking("cancel")} />
        </>
      )}
    </>
  );
};

const Shown = ({ invite }: { readonly invite: Invite }) => {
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
  }
};

const Inviting = ({ partnerName }: { readonly partnerName: string }) => {
  const { t } = useTranslation();
  const invite = useHouseholdInvite();
  return (
    <>
      <Text>{t("invite.intro", { partner: partnerName })}</Text>
      <Shown invite={invite} />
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
  const { partner } = youAndPartner(useHousehold());
  return (
    <Screen>
      <Heading>{t("invite.title")}</Heading>
      {partner.linked ? <Joined partnerName={partner.name} /> : <Inviting partnerName={partner.name} />}
    </Screen>
  );
};
