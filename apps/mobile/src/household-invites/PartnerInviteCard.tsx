import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card } from "../ui/Surfaces";
import { Text } from "../ui/Text";

const openInvite = () => router.push("/invite-partner");

export const PartnerInviteCard = () => {
  const { t } = useTranslation();
  return (
    <Card>
      <Text>{t("invite.offer")}</Text>
      <Button variant="secondary" label={t("invite.title")} onPress={openInvite} />
    </Card>
  );
};

export const SomeoneWaitingCard = () => {
  const { t } = useTranslation();
  return (
    <Card tone="highlight">
      <Text>{t("invite.someoneWaiting")}</Text>
      <Button variant="secondary" label={t("invite.answer")} onPress={openInvite} />
    </Card>
  );
};
