import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { ClosesKeyboardOnTap } from "./ClosesKeyboardOnTap";
import { spacing } from "./tokens";

const WayBackContext = createContext<(() => void) | undefined>(undefined);

export const WayBackProvider = (props: { readonly goBack: (() => void) | undefined; readonly children: ReactNode }) => (
  <WayBackContext value={props.goBack}>{props.children}</WayBackContext>
);

export const WayBack = ({ disabled }: { readonly disabled: boolean }) => {
  const { t } = useTranslation();
  const goBack = useContext(WayBackContext);
  if (!goBack) return null;
  return (
    <ClosesKeyboardOnTap style={{ alignItems: "flex-start", paddingHorizontal: spacing.xxl, paddingVertical: spacing.sm }}>
      <Button variant="secondary" label={t("common.back")} disabled={disabled} onPress={goBack} />
    </ClosesKeyboardOnTap>
  );
};
