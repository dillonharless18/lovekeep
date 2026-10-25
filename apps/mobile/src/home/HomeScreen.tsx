import type { CoupleId, CoupleView } from "@huddle/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import type { HuddleApi } from "../api/ports";

type Props = {
  readonly api: HuddleApi;
  readonly coupleId: CoupleId;
};

type State =
  | { readonly status: "loading" }
  | { readonly status: "loaded"; readonly couple: CoupleView }
  | { readonly status: "failed" };

export const HomeScreen = ({ api, coupleId }: Props) => {
  const { t } = useTranslation();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    api.getCouple(coupleId).then((result) => {
      if (cancelled) return;
      setState(
        result.ok
          ? { status: "loaded", couple: result.value }
          : { status: "failed" },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [api, coupleId]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        {state.status === "loading" && t("home.loading")}
        {state.status === "loaded" &&
          t("home.welcome", {
            first: state.couple.memberNames[0],
            second: state.couple.memberNames[1],
          })}
        {state.status === "failed" && t("home.unreachable")}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  title: { fontSize: 24, textAlign: "center" },
});
