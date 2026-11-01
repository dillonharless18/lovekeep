import { router } from "expo-router";
import { useCouple, useSession } from "../session/SessionProvider";
import { CoupleForm } from "./CoupleForm";
import { changesFrom, youAndPartner } from "./core";

export const EditCoupleScreen = () => {
  const { updateCouple } = useSession();
  const couple = useCouple();
  const { you, partner } = youAndPartner(couple);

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
        const changes = changesFrom(values);
        if (!changes.ok) return changes.error;

        const saved = await updateCouple(changes.value);
        if (!saved.ok) return "common.unreachable";
        router.back();
        return undefined;
      }}
    />
  );
};
