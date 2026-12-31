import type { MeetingId } from "@lovekeep/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { afterReveal, type RevealOutcome } from "./reveal";

export const RevealPrivateTopics = ({ meetingId, partnerName }: { readonly meetingId: MeetingId; readonly partnerName: string }) => {
  const { t } = useTranslation();
  const { call } = useSession();
  const [revealing, setRevealing] = useState(false);
  const [outcome, setOutcome] = useState<RevealOutcome>();

  const reveal = async () => {
    setRevealing(true);
    setOutcome(undefined);
    try {
      setOutcome(afterReveal(await call((api, sessionToken) => api.revealPrivateTopics(sessionToken, meetingId))));
    } finally {
      setRevealing(false);
    }
  };

  if (outcome?.kind === "revealed") return <Notice message={t("home.revealed", { partner: partnerName })} />;
  return (
    <>
      <Notice message={t("home.revealPrompt", { partner: partnerName })} />
      <Button variant="secondary" label={t("home.reveal", { partner: partnerName })} disabled={revealing} onPress={reveal} />
      {outcome && <Notice tone="error" message={t(outcome.problem)} />}
    </>
  );
};
