import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { HouseholdForm } from "./HouseholdForm";
import { setupFrom } from "./core";

export const SetupScreen = () => {
  const { state, setUpHousehold } = useSession();
  const { deviceTimeZone } = useDeps();
  const suggestedName = state.status === "needs-setup" ? state.suggestedName : undefined;

  return (
    <HouseholdForm
      title="household.setupTitle"
      submitLabel="household.continue"
      showLanguage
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
