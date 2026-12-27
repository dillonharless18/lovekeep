import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Surfaces";
import { stillSignedInMessage } from "./sign-out";
import { useSession } from "./SessionProvider";

export const StillSignedIn = () => {
  const { t } = useTranslation();
  const { stillSignedIn, stillSignedInSeen } = useSession();
  if (!stillSignedIn) return null;
  return (
    <>
      <Notice message={t(stillSignedInMessage(stillSignedIn))} />
      <Button variant="secondary" label={t("common.ok")} onPress={stillSignedInSeen} />
    </>
  );
};
