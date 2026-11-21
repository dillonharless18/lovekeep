import type { IdentityProvider } from "@kin/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useDeps } from "../deps";
import { signInMessage } from "../session/core";
import { useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import { providersToOffer } from "./core";

type Message = "signIn.failed" | "common.unreachable";
type Availability = Partial<Record<IdentityProvider, boolean>>;

export const SignInScreen = () => {
  const { t } = useTranslation();
  const { signInWith } = useDeps();
  const { signIn } = useSession();
  const [availability, setAvailability] = useState<Availability>({});
  const [message, setMessage] = useState<Message>();

  useEffect(() => {
    for (const [provider, providerSignIn] of Object.entries(signInWith)) {
      // A provider that can't say whether it's available counts as
      // unavailable, so the screen never waits on it.
      providerSignIn
        .isAvailable()
        .catch(() => false)
        .then((available) => setAvailability((known) => ({ ...known, [provider]: available })));
    }
  }, [signInWith]);

  const signInWithProvider = async (provider: IdentityProvider) => {
    setMessage(undefined);
    const result = await signIn(provider);
    if (!result.ok) setMessage(signInMessage(result.error));
  };

  const offer = providersToOffer(availability);
  const shown = offer.kind === "none" ? "signIn.unavailable" : message;

  return (
    <SafeAreaView style={ui.screen}>
      <View style={ui.content}>
        <Text style={ui.title}>{t("signIn.title")}</Text>
        <Text style={ui.body}>{t("signIn.body")}</Text>
        {offer.kind === "offer" && (
          <View style={styles.buttons}>
            {offer.providers.map((provider) => {
              const { Button } = signInWith[provider];
              return <Button key={provider} onPress={() => signInWithProvider(provider)} />;
            })}
          </View>
        )}
        {shown && <Text style={ui.error}>{t(shown)}</Text>}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  buttons: { gap: 12 },
});
