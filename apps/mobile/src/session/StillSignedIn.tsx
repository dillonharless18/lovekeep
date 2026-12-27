import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { useSession } from "./SessionProvider";

export const StillSignedIn = () => {
  const { t } = useTranslation();
  const { signOutDropped, signOutDropSeen } = useSession();
  if (!signOutDropped) return null;
  return (
    <>
      <Notice message={t("yourData.signOutDropped")} />
      <Button variant="secondary" label={t("common.ok")} onPress={signOutDropSeen} />
    </>
  );
};
