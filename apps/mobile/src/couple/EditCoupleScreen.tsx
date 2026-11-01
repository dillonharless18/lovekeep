import { CoupleChanges } from "@kin/shared";
import { router } from "expo-router";
import { useCouple, useSession } from "../session/SessionProvider";
import { CoupleForm, problemWith } from "./CoupleForm";

export const EditCoupleScreen = () => {
  const { updateCouple } = useSession();
  const couple = useCouple();
  const you = couple.members.find((member) => member.you);
  const partner = couple.members.find((member) => !member.you);
  if (!you || !partner) throw new Error("The Couple has no you and partner");

  return (
    <CoupleForm
      title="couple.editTitle"
      submitLabel="couple.save"
      showLanguage={false}
      initial={{
        yourName: you.name,
        partnerName: partner.name,
        partnerEmail: partner.email ?? "",
        language: couple.language,
      }}
      submit={async (values) => {
        const changes = CoupleChanges.safeParse({
          yourName: values.yourName,
          partnerName: values.partnerName,
          // An emptied field removes the email.
          partnerEmail: values.partnerEmail.trim() ? values.partnerEmail : null,
        });
        if (!changes.success) return problemWith(changes.error.issues);

        const saved = await updateCouple(changes.data);
        if (!saved.ok) return "common.unreachable";
        router.back();
        return undefined;
      }}
    />
  );
};
