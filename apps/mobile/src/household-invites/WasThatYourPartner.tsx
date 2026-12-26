import { formatWeekdayDayAndTime } from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { usePressCounts } from "../questions/usePressCounts";
import { useHousehold } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Notice } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { usedAgain, type WaitingJoinShown } from "./inviting";
import { Note } from "./Note";
import type { HouseholdInvite } from "./useHouseholdInvite";

const YesOrNo = (props: { readonly busy: boolean; readonly onYes: () => void; readonly onNo: () => void }) => {
  const { t } = useTranslation();
  const pressCounts = usePressCounts();
  const letThemIn = () => {
    if (pressCounts()) props.onYes();
  };
  return (
    <>
      <Button label={t("invite.confirm")} disabled={props.busy} onPress={letThemIn} />
      <Button variant="secondary" label={t("invite.decline")} disabled={props.busy} onPress={props.onNo} />
    </>
  );
};

export const WasThatYourPartner = (props: {
  readonly waitingJoin: WaitingJoinShown;
  readonly invite: HouseholdInvite;
}) => {
  const { t } = useTranslation();
  const { language, timeZone } = useHousehold();
  const [declining, setDeclining] = useState(false);
  const { waitingJoin, invite } = props;
  const when = formatWeekdayDayAndTime(new Date(waitingJoin.redeemedAt), timeZone, language);

  return (
    <>
      {usedAgain(invite.held) && <Notice tone="error" message={t("invite.usedAgain")} />}
      <Card>
        <Heading level="heading">{t("invite.wasThatPartner")}</Heading>
        <Text>{t("invite.usedAt", { when })}</Text>
        <Text>{t("invite.checkTheirPhone", { waitingTitle: t("join.waitingTitle") })}</Text>
        {!declining && (
          <YesOrNo
            busy={invite.busy}
            onYes={() => invite.answerJoin("confirm", waitingJoin.id)}
            onNo={() => setDeclining(true)}
          />
        )}
      </Card>
      {declining && (
        <DestructiveQuestion
          asks="decline-join"
          text={t("invite.declineQuestion")}
          busy={invite.busy}
          onKeep={() => setDeclining(false)}
          onConfirm={() => invite.answerJoin("decline", waitingJoin.id)}
        />
      )}
      <Note note={invite.held.note} />
    </>
  );
};
