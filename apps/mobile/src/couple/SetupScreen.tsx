import { CoupleSetup } from "@kin/shared";
import { useSession } from "../session/SessionProvider";
import { CoupleForm, problemWith } from "./CoupleForm";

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
        const setup = CoupleSetup.safeParse({
          yourName: values.yourName,
          partnerName: values.partnerName,
          ...(values.partnerEmail.trim() ? { partnerEmail: values.partnerEmail } : {}),
          language: values.language,
        });
        if (!setup.success) return problemWith(setup.error.issues);

        const saved = await setUpCouple(setup.data);
        return saved.ok ? undefined : "common.unreachable";
      }}
    />
  );
};
