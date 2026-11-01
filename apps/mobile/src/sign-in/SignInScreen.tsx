import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";

type Message = "signIn.failed" | "signIn.unavailable" | "common.unreachable";

export const SignInScreen = () => {
  const { t } = useTranslation();
  const { appleSignIn } = useDeps();
  const { signInWithApple } = useSession();
  const [available, setAvailable] = useState<boolean>();
  const [message, setMessage] = useState<Message>();

  useEffect(() => {
    appleSignIn.isAvailable().then(setAvailable);
  }, [appleSignIn]);

  const signIn = async () => {
    setMessage(undefined);
    const result = await signInWithApple();
    if (result.ok || result.error === "cancelled") return;
    setMessage(result.error === "unreachable" ? "common.unreachable" : "signIn.failed");
  };

  const shown = available === false ? "signIn.unavailable" : message;

  return (
    <SafeAreaView style={ui.screen}>
      <View style={ui.content}>
        <Text style={ui.title}>{t("signIn.title")}</Text>
        <Text style={ui.body}>{t("signIn.body")}</Text>
        {available && <appleSignIn.Button onPress={signIn} />}
        {shown && <Text style={ui.error}>{t(shown)}</Text>}
      </View>
    </SafeAreaView>
  );
};
