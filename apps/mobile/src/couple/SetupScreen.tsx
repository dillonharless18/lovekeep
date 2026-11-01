import { useSession } from "../session/SessionProvider";
import { CoupleForm } from "./CoupleForm";
import { setupFrom } from "./core";

export const SetupScreen = () => {
  const { state, setUpCouple } = useSession();
  const suggestedName = state.status === "needs-setup" ? state.suggestedName : undefined;

  return (
    <CoupleForm
      title="couple.setupTitle"
      submitLabel="couple.continue"
      showLanguage
      initial={{ yourName: suggestedName ?? "", partnerName: "", partnerEmail: "", language: "en" }}
      submit={async (values) => {
        const setup = setupFrom(values);
        if (!setup.ok) return setup.error;

        const saved = await setUpCouple(setup.value);
        return saved.ok ? undefined : "common.unreachable";
      }}
    />
  );
};
