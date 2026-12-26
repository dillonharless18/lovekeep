import type { IdentityProvider } from "@lovekeep/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDeps } from "../deps";
import { signInMessage } from "../session/core";
import { useSession } from "../session/SessionProvider";
import { Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { Stack } from "../ui/Rows";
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
    <Screen>
      <Heading>{t("signIn.title")}</Heading>
      <Text tone="muted">{t("signIn.body")}</Text>
      {offer.kind === "offer" && (
        <Stack>
          {offer.providers.map((provider) => {
            const { Button } = signInWith[provider];
            return <Button key={provider} onPress={() => signInWithProvider(provider)} />;
          })}
        </Stack>
      )}
      {shown && <Notice tone="error" message={t(shown)} />}
    </Screen>
  );
};
