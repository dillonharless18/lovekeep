import { formatWeekdayDayAndTime } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDeps } from "../deps";
import { confirmationCounts } from "../questions/core";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import type { WaitingJoinShown } from "./core";
import { Note } from "./Note";
import type { HouseholdInvite } from "./useHouseholdInvite";

export const WasThatYourPartner = (props: {
  readonly waitingJoin: WaitingJoinShown;
  readonly invite: HouseholdInvite;
}) => {
  const { t } = useTranslation();
  const { clock } = useDeps();
  const { language, timeZone } = useHousehold();
  const [askedAt] = useState(() => clock.now());
  const [declining, setDeclining] = useState(false);
  const { waitingJoin, invite } = props;
  const when = formatWeekdayDayAndTime(new Date(waitingJoin.redeemedAt), timeZone, language);

  const letThemIn = () => {
    if (confirmationCounts(askedAt, clock.now())) invite.answerJoin("confirm", waitingJoin.id);
  };

  return (
    <>
      <Card>
        <Heading level="heading">{t("invite.wasThatPartner")}</Heading>
        <Text>{t("invite.usedAt", { when })}</Text>
        <Text>{t("invite.checkTheirPhone")}</Text>
        {!declining && (
          <>
            <Button label={t("invite.confirm")} disabled={invite.busy} onPress={letThemIn} />
            <Button
              variant="secondary"
              label={t("invite.decline")}
              disabled={invite.busy}
              onPress={() => setDeclining(true)}
            />
          </>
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
