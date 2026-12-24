import { useTranslation } from "react-i18next";
import { useDeps } from "../deps";
import { JoinScreen } from "../household-invites/JoinScreen";
import { useJoining } from "../household-invites/useJoining";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Card, Screen } from "../ui/Surfaces";
import { Text } from "../ui/Text";
import { HouseholdForm } from "./HouseholdForm";
import { setupFrom } from "./core";

const SetUpHousehold = ({ onHaveACode }: { readonly onHaveACode: () => void }) => {
  const { t } = useTranslation();
  const { state, setUpHousehold } = useSession();
  const { deviceTimeZone } = useDeps();
  const suggestedName = state.status === "needs-setup" ? state.suggestedName : undefined;

  return (
    <HouseholdForm
      title="household.setupTitle"
      submitLabel="household.continue"
      showLanguage
      offer={
        <Card tone="fill">
          <Text>{t("join.offer")}</Text>
          <Button variant="secondary" label={t("join.haveACode")} onPress={onHaveACode} />
        </Card>
      }
      initial={{
        yourName: suggestedName ?? "",
        yourEmail: "",
        partnerName: "",
        partnerEmail: "",
        language: "en",
      }}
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
  const { shown } = joining;
  switch (shown.kind) {
    case "checking":
      return <Screen />;
    case "set-up":
      return <SetUpHousehold onHaveACode={joining.enterCode} />;
    default:
      return <JoinScreen shown={shown} joining={joining} onSetUpInstead={joining.setUpInstead} />;
  }
};
