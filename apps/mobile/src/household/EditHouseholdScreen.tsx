import { useNavigation } from "expo-router";
import { useHousehold, useSession } from "../session/SessionProvider";
import { HouseholdForm } from "./HouseholdForm";
import { afterEditSaved, changesFrom, youAndPartner } from "./core";

export const EditHouseholdScreen = () => {
  const { updateHousehold } = useSession();
  const household = useHousehold();
  const navigation = useNavigation();
  const { you, partner } = youAndPartner(household);

  return (
    <HouseholdForm
      title="household.editTitle"
      submitLabel="household.save"
      showLanguage={false}
      initial={{
        yourName: you.name,
        yourEmail: you.email ?? "",
        partnerName: partner.name,
        partnerEmail: partner.email ?? "",
        language: household.language,
      }}
      submit={async (_values, edits) => {
        const changes = changesFrom(edits, { you, partner });
        if (!changes.ok) return changes.error;

        const saved = await updateHousehold(changes.value);
        if (!saved.ok) return "common.unreachable";
        if (afterEditSaved({ isFocused: navigation.isFocused() }).kind === "leave") navigation.goBack();
        return undefined;
      }}
    />
  );
};
