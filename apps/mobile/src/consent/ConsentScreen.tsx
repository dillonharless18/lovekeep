import { MeetingId, type MemberId } from "@kin/shared";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { youAndPartner } from "../household/core";
import { heldElsewhereAfter, heldElsewhereLine } from "../meetings/held-elsewhere";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { afterConsent, confirmationToggled, consentStage, everyoneConfirmed, type ConsentOutcome } from "./core";

const EndState = ({ message }: { readonly message: string }) => {
  const { t } = useTranslation();
  return (
    <Screen>
      <Text>{message}</Text>
      <Button label={t("consent.backHome")} onPress={() => router.dismissTo("/")} />
    </Screen>
  );
};

export const ConsentScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const household = useHousehold();
  const { members } = household;
  const linkedMeetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting).data;
  const [confirmed, setConfirmed] = useState<ReadonlySet<MemberId>>(new Set());
  const [recording, setRecording] = useState(false);
  const recordingNow = useRef(false);
  const [outcome, setOutcome] = useState<ConsentOutcome | undefined>();

  const stage = consentStage(linkedMeetingId, outcome);
  if (stage.kind === "ended") return <EndState message={t(stage.message)} />;
  if (stage.kind === "held-elsewhere") {
    const { key, values } = heldElsewhereLine(heldElsewhereAfter(stage.error, youAndPartner(household).partner.name));
    return <EndState message={t(key, values)} />;
  }
  if (stage.kind === "recorded") {
    return <Redirect href={{ pathname: "/record", params: { meeting: stage.meetingId } }} />;
  }

  const { meetingId } = stage;
  const ready = everyoneConfirmed(members, confirmed) && !recording;
  const recordConsent = async () => {
    if (recordingNow.current) return;
    recordingNow.current = true;
    setRecording(true);
    try {
      setOutcome(afterConsent(await call((api, token) => api.recordConsent(token, meetingId))));
    } finally {
      recordingNow.current = false;
      setRecording(false);
    }
  };

  return (
    <Screen>
      <Heading>{t("consent.title")}</Heading>
      <Text tone="muted">{t("consent.intro")}</Text>
      <Card>
        {members.map((member) => (
          <Checkbox
            key={member.id}
            label={t("consent.memberAgrees", { name: member.name })}
            checked={confirmed.has(member.id)}
            disabled={recording}
            onPress={() => setConfirmed((current) => confirmationToggled(current, member.id))}
          />
        ))}
      </Card>
      <Button label={t("consent.confirm")} disabled={!ready} onPress={recordConsent} />
      {stage.unreachable && <Notice tone="error" message={t("common.unreachable")} />}
    </Screen>
  );
};
