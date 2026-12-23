import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button } from "./Button";
import { spacing } from "./tokens";

const WayBackContext = createContext<(() => void) | undefined>(undefined);

export const WayBackProvider = (props: { readonly goBack: (() => void) | undefined; readonly children: ReactNode }) => (
  <WayBackContext value={props.goBack}>{props.children}</WayBackContext>
);

export const WayBack = () => {
  const { t } = useTranslation();
  const goBack = useContext(WayBackContext);
  if (!goBack) return null;
  return (
    <View style={{ alignItems: "flex-start", paddingHorizontal: spacing.xxl, paddingVertical: spacing.sm }}>
      <Button variant="secondary" label={t("common.back")} onPress={goBack} />
    </View>
  );
};
