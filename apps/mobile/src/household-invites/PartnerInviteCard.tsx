import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card } from "../ui/Surfaces";
import { Text } from "../ui/Text";

export const PartnerInviteCard = () => {
  const { t } = useTranslation();
  return (
    <Card>
      <Text>{t("invite.offer")}</Text>
      <Button variant="secondary" label={t("invite.title")} onPress={() => router.push("/invite-partner")} />
    </Card>
  );
};
