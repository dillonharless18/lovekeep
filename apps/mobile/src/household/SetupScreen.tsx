import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDeps } from "../deps";
import { JoinScreen } from "../household-invites/JoinScreen";
import { useJoining } from "../household-invites/useJoining";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Screen } from "../ui/Surfaces";
import { Text } from "../ui/Text";
import { HouseholdForm } from "./HouseholdForm";
import { setupFrom, type HouseholdFormValues } from "./core";

const SetUpHousehold = (props: {
  readonly typedBefore: HouseholdFormValues | undefined;
  readonly onHaveACode: (typed: HouseholdFormValues) => void;
}) => {
  const { t } = useTranslation();
  const { state, setUpHousehold } = useSession();
  const { deviceTimeZone } = useDeps();
  const suggestedName = state.status === "needs-setup" ? state.suggestedName : undefined;
  const [initial] = useState<HouseholdFormValues>(
    props.typedBefore ?? {
      yourName: suggestedName ?? "",
      yourEmail: "",
      partnerName: "",
      partnerEmail: "",
      language: "en",
    },
  );

  return (
    <HouseholdForm
      title="household.setupTitle"
      submitLabel="household.continue"
      showLanguage
      beforeNames={(typed) => (
        <Card tone="fill">
          <Text>{t("join.offer")}</Text>
          <Button variant="secondary" label={t("join.haveACode")} onPress={() => props.onHaveACode(typed)} />
        </Card>
      )}
      held={initial}
      submit={async (values) => {
        const setup = setupFrom(values, deviceTimeZone());
        if (!setup.ok) return setup.error;

        const saved = await setUpHousehold(setup.value);
        return saved.ok ? undefined : "common.unreachable";
      }}
    />
  );
};

export const SetupScreen = () => {
  const joining = useJoining({ kind: "checking" });
  const [typedBefore, setTypedBefore] = useState<HouseholdFormValues>();
  const { shown } = joining;
  const haveACode = (typed: HouseholdFormValues) => {
    setTypedBefore(typed);
    joining.enterCode();
  };
  switch (shown.kind) {
    case "checking":
      return <Screen />;
    case "set-up":
      return <SetUpHousehold typedBefore={typedBefore} onHaveACode={haveACode} />;
    default:
      return <JoinScreen shown={shown} joining={joining} onSetUpInstead={joining.setUpInstead} />;
  }
};
