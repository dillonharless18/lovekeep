import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { Notice } from "./Surfaces";

export const UnreachableNotice = ({ onRetry }: { readonly onRetry: () => void }) => {
  const { t } = useTranslation();
  return (
    <>
      <Notice tone="error" message={t("common.unreachable")} />
      <Button label={t("common.retry")} onPress={onRetry} />
    </>
  );
};
