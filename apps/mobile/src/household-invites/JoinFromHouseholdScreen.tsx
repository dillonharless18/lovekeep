import { router } from "expo-router";
import { Screen } from "../ui/Surfaces";
import { JoinScreen } from "./JoinScreen";
import { useJoining } from "./useJoining";

const ROUTES = { openHome: () => router.dismissTo("/"), openYourData: () => router.push("/your-data") };

export const JoinFromHouseholdScreen = () => {
  const joining = useJoining({ kind: "enter-code" }, ROUTES);
  const { shown } = joining;
  if (shown.kind === "checking" || shown.kind === "set-up") return <Screen />;
  return <JoinScreen shown={shown} joining={joining} onOpenYourData={joining.openYourData} />;
};
